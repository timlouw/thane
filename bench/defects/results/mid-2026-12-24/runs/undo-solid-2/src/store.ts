import { deleteTask, fetchTasks, renameTask, restoreTask, setDone, type Task } from './api.js';

/** One click that was saved: it sets one thing of one task. */
export type Change = { id: number; name: string; undoOf?: Change } & (
  | { field: 'title'; value: string; before: string }
  | { field: 'done' | 'present'; value: boolean; before: boolean }
);

type Entry = Change & {
  status: 'pending' | 'accepted' | 'declined';
  /** the first read asked after the save was accepted */
  readFrom: number;
};

const UNDO_LIMIT = 5;

export function createTaskModel(changed: () => void) {
  let server = new Map<number, Task>();
  /** every task as last heard of, so that a deleted one can be shown again */
  const known = new Map<number, Task>();
  const log: Entry[] = [];
  /** changes that still override what the server's list says, oldest first */
  let held: Entry[] = [];
  let loaded = false;
  let loadError: string | null = null;
  let message = '';
  let reads = 0;
  let applied = 0;

  const latest = (id: number, field: Change['field']) =>
    [...held].reverse().find((entry) => entry.id === id && entry.field === field);

  function show(id: number): Task | undefined {
    const present = latest(id, 'present');
    const task = present ? (present.value ? known.get(id) : undefined) : server.get(id);
    if (!task) return undefined;
    const title = latest(id, 'title');
    const done = latest(id, 'done');
    return {
      id,
      title: title ? String(title.value) : task.title,
      done: done ? done.value === true : task.done,
    };
  }

  function rows(): Task[] {
    const ids = new Set([...server.keys(), ...held.map((entry) => entry.id)]);
    return [...ids].sort((a, b) => a - b).flatMap((id) => show(id) ?? []);
  }

  /** what Undo can take back: the clicks replayed as if the declined ones were never made */
  function undoable(): Entry[] {
    let stack: Entry[] = [];
    for (const entry of log) {
      if (entry.status === 'declined') continue;
      if (entry.undoOf) stack = stack.filter((other) => other !== entry.undoOf);
      else stack = [...stack, entry].slice(-UNDO_LIMIT);
    }
    return stack;
  }

  /** drops the overrides that the server's list now covers, never before an older one of the same thing */
  function retire() {
    const blocked = new Set<string>();
    held = held.filter((entry) => {
      const key = `${entry.id} ${entry.field}`;
      if (blocked.has(key) || entry.status !== 'accepted' || entry.readFrom > applied) {
        blocked.add(key);
        return true;
      }
      const task = known.get(entry.id);
      if (task && !server.has(entry.id)) {
        if (entry.field === 'title') known.set(entry.id, { ...task, title: entry.value });
        if (entry.field === 'done') known.set(entry.id, { ...task, done: entry.value });
      }
      return false;
    });
  }

  function read() {
    const seq = ++reads;
    fetchTasks().then(
      (tasks) => {
        if (seq <= applied) return;
        applied = seq;
        loaded = true;
        server = new Map(tasks.map((task) => [task.id, task]));
        for (const task of tasks) known.set(task.id, task);
        retire();
        changed();
      },
      (error: Error) => {
        if (seq <= applied) return;
        if (loaded) message = `could not reload: ${error.message}`;
        else loadError = error.message;
        changed();
      },
    );
  }

  function send(change: Change): Promise<unknown> {
    if (change.field === 'title') return renameTask(change.id, change.value);
    if (change.field === 'done') return setDone(change.id, change.value);
    return change.value ? restoreTask(change.id) : deleteTask(change.id);
  }

  function describe(change: Change): string {
    const name = `"${change.name}"`;
    if (change.field === 'title') return `rename ${name}`;
    if (change.field === 'done') return `mark ${name} ${change.value ? 'done' : 'not done'}`;
    return `${change.value ? 'restore' : 'delete'} ${name}`;
  }

  function declined(entry: Entry) {
    entry.status = 'declined';
    held = held.filter((other) => other !== entry);
    // The next change of the same thing now starts from where this one started.
    const next = log
      .slice(log.indexOf(entry) + 1)
      .find((other) => other.id === entry.id && other.field === entry.field && other.status !== 'declined');
    if (next?.field === 'title' && entry.field === 'title') next.before = entry.before;
    if (next?.field === 'done' && entry.field === 'done') next.before = entry.before;
    retire();
  }

  function make(change: Change) {
    const entry: Entry = { ...change, status: 'pending', readFrom: 0 };
    log.push(entry);
    held.push(entry);
    message = '';
    changed();
    send(entry).then(
      () => {
        entry.status = 'accepted';
        entry.readFrom = reads + 1;
        read();
        changed();
      },
      (error: Error) => {
        declined(entry);
        message = `could not ${describe(entry)}: ${error.message}`;
        changed();
      },
    );
  }

  return {
    load() {
      loadError = null;
      changed();
      read();
    },
    view: () => ({
      loaded,
      loadError,
      message,
      rows: rows(),
      saving: log.some((entry) => entry.status === 'pending'),
      undoCount: undoable().length,
    }),
    toggle(id: number) {
      const task = show(id);
      if (task) make({ id, name: task.title, field: 'done', value: !task.done, before: task.done });
    },
    remove(id: number) {
      const task = show(id);
      if (task) make({ id, name: task.title, field: 'present', value: false, before: true });
    },
    rename(id: number, text: string) {
      const task = show(id);
      const title = text.trim();
      if (task && title && title !== task.title) {
        make({ id, name: task.title, field: 'title', value: title, before: task.title });
      }
    },
    undo() {
      const target = undoable().at(-1);
      if (!target) return;
      const { id } = target;
      const task = show(id);
      const name = task?.title ?? latest(id, 'title')?.value.toString() ?? known.get(id)?.title ?? '';
      const undo = { id, name, undoOf: target };
      if (target.field === 'title') {
        make({ ...undo, field: 'title', value: target.before, before: task?.title ?? name });
      } else if (target.field === 'done') {
        make({ ...undo, field: 'done', value: target.before, before: task?.done ?? target.value });
      } else {
        make({ ...undo, field: 'present', value: true, before: false });
      }
    },
  };
}
