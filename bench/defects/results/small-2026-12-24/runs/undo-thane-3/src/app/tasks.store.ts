import { action, batch, computed, effect, signal, untrack, type Signal } from 'thane';
import { deleteTask, fetchTasks, renameTask, restoreTask, setDone, type Task } from '../api.js';

// What a task shows: its title, its mark and whether the server no longer has it.
type Shown = { title: string; done: boolean; gone: boolean };
// What a change does to a task. `full` sets the whole task (a restore brings back what a delete removed).
type Patch = { title?: string; done?: boolean; gone?: boolean; full?: boolean };
type Kind = 'rename' | 'toggle' | 'delete' | 'restore';
// Every change the user made, undos included, in the order they were made. An undo names the change it takes back.
type Change = {
  seq: number;
  id: number;
  kind: Kind;
  patch: Patch;
  shown: string;
  undoes?: number;
  status: 'pending' | 'accepted' | 'declined';
  // the value of `asks` when the save was accepted: the list read that starts after this covers the change
  asked?: number;
};
type Entry = { change: Change; taken: boolean; dropped: boolean };

const UNDO_LIMIT = 5;

const base = signal<Task[]>([]);
// the `n` of the newest list read that has been applied (0: none yet)
const appliedN = signal(0);
// how many list reads have been asked for; every accepted save asks one more
const asks = signal(1);
const events = signal<Change[]>([]);
export const message = signal('');
// the ids whose title editor is open, and each editor's text
export const editing = signal<number[]>([]);
const drafts = new Map<number, Signal<string>>();
// what each task showed before its first change: the start of every replay
const origins = new Map<number, Shown>();
const ids = { seq: 0 };

const apply = (s: Shown | undefined, p: Patch): Shown | undefined => {
  if (p.full) return { title: p.title ?? '', done: p.done ?? false, gone: false };
  if (s === undefined) return undefined;
  return { title: p.title ?? s.title, done: p.done ?? s.done, gone: p.gone ?? s.gone };
};

const fromList = (list: Task[], id: number): Shown | undefined => {
  const task = list.find((one) => one.id === id);
  return task === undefined ? undefined : { title: task.title, done: task.done, gone: false };
};

// The list reads are newest-wins: the latest applied read is the server's word, and a change stays over it
// until a read that was asked after its save has been applied.
const live = (covered: number): Change[] =>
  events().filter((c) => c.status !== 'declined' && !(c.status === 'accepted' && (c.asked ?? 0) < covered));

const fold = (s: Shown | undefined, changes: Change[], id: number): Shown | undefined =>
  changes.reduce<Shown | undefined>((acc, c) => (c.id === id ? apply(acc, c.patch) : acc), s);

const displayed = (id: number): Shown | undefined => fold(fromList(base(), id), live(appliedN()), id);

// The list read: asked with the current `asks`, so a save that was accepted before the read started is covered by it.
export const load = computed(async () => {
  const n = asks();
  return { n, tasks: await fetchTasks() };
});

effect(() => {
  const result = load();
  if (result === undefined) return;
  untrack(() => {
    if (result.n <= appliedN()) return;
    batch(() => {
      base(result.tasks);
      appliedN(result.n);
    });
  });
});

effect(() => {
  const error = load.error();
  if (error === undefined) return;
  untrack(() => {
    if (appliedN() > 0) message(`could not reload: ${error.message}`);
  });
});

export const loaded = computed(() => appliedN() > 0);
export const loadingFirst = computed(() => appliedN() === 0 && load.error() === undefined);
export const firstError = computed(() => (appliedN() > 0 ? undefined : load.error()));
export const retry = (): void => {
  load.reload();
};

export const rows = computed(() => {
  const covered = appliedN();
  const pending = live(covered);
  const list = base();
  const all = new Set<number>(list.map((task) => task.id));
  for (const c of pending) all.add(c.id);
  return Array.from(all)
    .sort((a, b) => a - b)
    .flatMap((id) => {
      const s = fold(fromList(list, id), pending, id);
      return s !== undefined && !s.gone ? [{ id, title: s.title, done: s.done }] : [];
    });
});

export const doneCount = computed(() => rows().filter((row) => row.done).length);
export const saving = computed(() => events().some((c) => c.status === 'pending'));

// The stack of changes that undo can take back. Replayed from the events that were not declined, so a declined
// change leaves it as if it had never been made. Only the five latest changes not yet taken back are kept.
const stackOf = (all: Change[]): Entry[] => {
  const entries: Entry[] = [];
  for (const c of all) {
    if (c.status === 'declined') continue;
    if (c.undoes !== undefined) {
      const hit = entries.find((e) => e.change.seq === c.undoes);
      if (hit !== undefined) hit.taken = true;
      continue;
    }
    entries.push({ change: c, taken: false, dropped: false });
    const open = entries.filter((e) => !e.taken && !e.dropped);
    if (open.length > UNDO_LIMIT) open[0].dropped = true;
  }
  return entries;
};

export const undoCount = computed(() => stackOf(events()).filter((e) => !e.taken && !e.dropped).length);

// What the task showed just before the change with this seq, replayed from what it showed before its first change.
const before = (id: number, seq: number): Shown | undefined => {
  let s = origins.get(id);
  for (const c of events()) {
    if (c.id === id && c.seq < seq && c.status !== 'declined') s = apply(s, c.patch);
  }
  return s;
};

const call = (c: Change): Promise<unknown> => {
  if (c.kind === 'rename') return renameTask(c.id, c.patch.title ?? '');
  if (c.kind === 'toggle') return setDone(c.id, c.patch.done ?? false);
  if (c.kind === 'delete') return deleteTask(c.id);
  return restoreTask(c.id);
};

const failure = (c: Change, text: string): string => {
  if (c.kind === 'rename') return `could not rename "${c.shown}": ${text}`;
  if (c.kind === 'toggle') return `could not mark "${c.shown}" ${c.patch.done ? 'done' : 'not done'}: ${text}`;
  if (c.kind === 'delete') return `could not delete "${c.shown}": ${text}`;
  return `could not restore "${c.shown}": ${text}`;
};

// Saves a change. A declined one leaves the overlay and the undo stack; an accepted one asks for a new list read.
const send = action(async (change: Change) => {
  try {
    await call(change);
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    events(events().map((c): Change => (c.seq === change.seq ? { ...c, status: 'declined' } : c)));
    message(failure(change, text));
    return;
  }
  const asked = asks();
  events(events().map((c): Change => (c.seq === change.seq ? { ...c, status: 'accepted', asked } : c)));
  asks(asked + 1);
});

const start = (kind: Kind, id: number, patch: Patch, shown: string, undoes?: number): void => {
  if (!origins.has(id)) {
    const first = displayed(id);
    if (first !== undefined) origins.set(id, first);
  }
  const change: Change = { seq: ++ids.seq, id, kind, patch, shown, undoes, status: 'pending' };
  events([...events(), change]);
  message('');
  void send(change);
};

export const toggleTask = (id: number): void => {
  const v = displayed(id);
  if (v !== undefined) start('toggle', id, { done: !v.done }, v.title);
};

export const removeTask = (id: number): void => {
  const v = displayed(id);
  if (v !== undefined) start('delete', id, { gone: true }, v.title);
};

export const undo = (): void => {
  const target = stackOf(events())
    .filter((e) => !e.taken && !e.dropped)
    .pop();
  if (target === undefined) return;
  const c = target.change;
  const was = before(c.id, c.seq);
  if (was === undefined) return;
  const now = displayed(c.id);
  if (c.kind === 'rename') start('rename', c.id, { title: was.title }, now?.title ?? was.title, c.seq);
  else if (c.kind === 'toggle') start('toggle', c.id, { done: was.done }, now?.title ?? was.title, c.seq);
  else if (c.kind === 'delete') start('restore', c.id, { title: was.title, done: was.done, full: true }, was.title, c.seq);
};

export const startEdit = (id: number): void => {
  const v = displayed(id);
  if (v === undefined) return;
  drafts.set(id, signal(v.title));
  editing([...editing().filter((x) => x !== id), id]);
};

export const draftOf = (id: number): Signal<string> => drafts.get(id) ?? signal('');

export const cancelEdit = (id: number): void => {
  editing(editing().filter((x) => x !== id));
};

export const finishEdit = (id: number): void => {
  const draft = drafts.get(id);
  const v = displayed(id);
  cancelEdit(id);
  if (draft === undefined || v === undefined) return;
  const title = draft().trim();
  if (title !== '' && title !== v.title) start('rename', id, { title }, v.title);
};
