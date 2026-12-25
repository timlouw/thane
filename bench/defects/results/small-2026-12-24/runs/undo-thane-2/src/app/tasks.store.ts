import { action, computed, effect, signal } from 'thane';
import { deleteTask, fetchTasks, renameTask, restoreTask, setDone } from '../api.js';
import type { Task } from '../api.js';

/** A change the page made, kept for undo: the task as it was before the change */
type Entry = { seq: number; kind: 'title' | 'done' | 'delete'; id: number; before: Task };

/**
 * A save. A change has its own entry; an undo (`undo`) takes its entry back, and what it saves is the entry's
 * value (`restore` brings a deleted task back as it was).
 */
type Op = {
  seq: number;
  id: number;
  kind: 'title' | 'done' | 'delete' | 'restore';
  /** the title the task showed before this save's change: the message names it */
  label: string;
  set?: Partial<Task>;
  present?: boolean;
  snapshot?: Task;
  entry: Entry;
  undo: boolean;
  state: 'air' | 'accepted';
  /** the count of reads asked when the save answered: a read asked after that has seen the save */
  acceptedAt: number;
};

/** How many changes can be taken back */
const WINDOW = 5;

export const createTasks = () => {
  // Plain counters, not signals: `reads` counts the reads it starts, and a save notes that count when it answers
  const count = { seq: 0, asked: 0 };

  // The list as the server gave it. Reads are asked for once at the start and again after each accepted save
  const listing = computed(async () => {
    const asked = ++count.asked;
    return { asked, tasks: await fetchTasks() };
  });

  // Saves in order of their change; a save is kept until its answer and a read asked after it have arrived
  const ops = signal<Op[]>([]);
  // The changes that can be taken back, oldest first
  const stack = signal<Entry[]>([]);
  const message = signal('');

  // The saves still shown over the list: per task, a save that is settled waits until the saves before it are settled
  const live = computed(() => {
    const read = listing();
    const blocked = new Set<number>();
    const out: Op[] = [];
    for (const op of ops()) {
      const settled = op.state === 'accepted' && read !== undefined && read.asked > op.acceptedAt;
      if (settled && !blocked.has(op.id)) continue;
      blocked.add(op.id);
      out.push(op);
    }
    return out;
  });

  // The tasks the page shows: the list as read, with the saves over it in order
  const shown = computed(() => {
    const read = listing();
    if (read === undefined) return [] as Task[];
    const rows = new Map<number, Task>(read.tasks.map((task) => [task.id, task]));
    for (const op of live()) {
      if (op.present === false) rows.delete(op.id);
      else if (op.present) rows.set(op.id, { ...op.snapshot! });
      else {
        const row = rows.get(op.id);
        if (row) rows.set(op.id, { ...row, ...op.set });
      }
    }
    return [...rows.values()].sort((a, b) => a.id - b.id);
  });

  const doneCount = computed(() => shown().filter((task) => task.done).length);
  const saving = computed(() => (ops().some((op) => op.state === 'air') ? 'saving' : ''));
  const undoable = computed(() => stack().length);
  const failure = computed(() => listing.error()?.message ?? '');

  // A read that follows a save and fails: the rows stay, and the page says so
  effect(() => {
    const error = listing.error();
    if (error !== undefined && listing() !== undefined) message(`could not reload: ${error.message}`);
  });

  const shownTask = (id: number) => shown().find((task) => task.id === id);

  const record = (kind: Entry['kind'], before: Task): Entry => {
    const entry: Entry = { seq: ++count.seq, kind, id: before.id, before };
    stack([...stack(), entry].slice(-WINDOW));
    return entry;
  };
  const reinstate = (entry: Entry) => {
    stack([...stack(), entry].sort((a, b) => a.seq - b.seq).slice(-WINDOW));
  };
  const forget = (entry: Entry) => {
    stack(stack().filter((each) => each.seq !== entry.seq));
  };

  const failedText = (op: Op) => {
    const name = `"${op.label}"`;
    if (op.kind === 'title') return `could not rename ${name}`;
    if (op.kind === 'done') return op.set?.done ? `could not mark ${name} done` : `could not mark ${name} not done`;
    if (op.kind === 'delete') return `could not delete ${name}`;
    return `could not restore ${name}`;
  };

  const decline = (op: Op, reason: string) => {
    ops(ops().filter((each) => each.seq !== op.seq));
    if (op.undo) reinstate(op.entry);
    else forget(op.entry);
    message(`${failedText(op)}: ${reason}`);
  };

  const save = action(async (op: Op) => {
    try {
      if (op.kind === 'title') await renameTask(op.id, op.set!.title!);
      else if (op.kind === 'done') await setDone(op.id, op.set!.done!);
      else if (op.kind === 'delete') await deleteTask(op.id);
      else await restoreTask(op.id);
    } catch (error) {
      decline(op, error instanceof Error ? error.message : String(error));
      return;
    }
    ops(ops().map((each) => (each.seq === op.seq ? { ...each, state: 'accepted', acceptedAt: count.asked } : each)));
    listing.reload();
  });

  const start = (fresh: Omit<Op, 'seq' | 'state' | 'acceptedAt'>) => {
    const op: Op = { ...fresh, seq: ++count.seq, state: 'air', acceptedAt: 0 };
    ops([...ops(), op]);
    void save(op);
  };

  const rename = (id: number, typed: string) => {
    const current = shownTask(id);
    const title = typed.trim();
    if (!current || title === '' || title === current.title) return;
    message('');
    start({ id, kind: 'title', label: current.title, set: { title }, entry: record('title', current), undo: false });
  };

  const toggleDone = (id: number, done: boolean) => {
    const current = shownTask(id);
    if (!current || current.done === done) return;
    message('');
    start({ id, kind: 'done', label: current.title, set: { done }, entry: record('done', current), undo: false });
  };

  const remove = (id: number) => {
    const current = shownTask(id);
    if (!current) return;
    message('');
    start({ id, kind: 'delete', label: current.title, present: false, entry: record('delete', current), undo: false });
  };

  const undo = () => {
    const entry = stack()[stack().length - 1];
    if (!entry) return;
    stack(stack().slice(0, -1));
    message('');
    const label = shownTask(entry.id)?.title ?? entry.before.title;
    if (entry.kind === 'delete') {
      start({ id: entry.id, kind: 'restore', label, present: true, snapshot: entry.before, entry, undo: true });
    } else if (entry.kind === 'title') {
      start({ id: entry.id, kind: 'title', label, set: { title: entry.before.title }, entry, undo: true });
    } else {
      start({ id: entry.id, kind: 'done', label, set: { done: entry.before.done }, entry, undo: true });
    }
  };

  return { listing, shown, shownTask, doneCount, saving, undoable, failure, message, rename, toggleDone, remove, undo };
};
