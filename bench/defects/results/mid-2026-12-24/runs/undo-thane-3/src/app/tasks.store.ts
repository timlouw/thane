import { action, computed, effect, signal, untrack } from 'thane';
import { deleteTask, fetchTasks, renameTask, restoreTask, setDone, type Task } from '../api.js';

type Edit =
  | { field: 'title'; value: string }
  | { field: 'done'; value: boolean }
  | { field: 'deleted'; value: boolean };

// One click that was saved: a change, or an undo of one
type Change = Edit & {
  n: number;
  id: number;
  status: 'pending' | 'accepted' | 'declined';
  mark: number; // reads asked when it was accepted: a later read holds it
  under: number[]; // the changes of the same field that showed over the server's task at the click
  server: Task; // the server's task at the click
  label: string; // the title shown before it
  undoes?: number;
};

const counter = { reads: 0, changes: 0 };

export const loaded = computed(async () => {
  const seq = ++counter.reads;
  const rows = await fetchTasks();
  return { seq, rows };
});

const changes = signal<Change[]>([]);
export const message = signal('');

const sameKey = (a: Change, b: { id: number; field: Edit['field'] }) => a.id === b.id && a.field === b.field;

// The changes that still show over what was read
const visible = computed(() => {
  const seq = loaded()?.seq ?? 0;
  const live = changes().filter((change) => change.status !== 'declined');
  const unread = (change: Change) => change.status === 'pending' || seq <= change.mark;
  return live.filter((change) => live.some((other) => other.n <= change.n && sameKey(other, change) && unread(other)));
});

const applyEdit = (task: Task, change: Change): Task => {
  if (change.field === 'title') return { ...task, title: change.value };
  if (change.field === 'done') return { ...task, done: change.value };
  return task;
};

// A deleted task as it comes back: the server's task of then, with every change made to it
const revived = (server: Task) =>
  changes()
    .filter((change) => change.id === server.id && change.status !== 'declined')
    .reduce(applyEdit, server);

export const shown = computed(() => {
  const rows = new Map((loaded()?.rows ?? []).map((task) => [task.id, task]));
  const removed = new Map<number, Task>();
  for (const change of visible()) {
    const task = rows.get(change.id);
    if (change.field !== 'deleted') {
      if (task) rows.set(change.id, applyEdit(task, change));
    } else if (change.value) {
      if (task) {
        removed.set(change.id, task);
        rows.delete(change.id);
      }
    } else if (!task) {
      rows.set(change.id, removed.get(change.id) ?? revived(change.server));
    }
  }
  return [...rows.values()].sort((a, b) => a.id - b.id);
});

// The five latest changes not taken back, as if the declined clicks had never been made
export const undoable = computed(() => {
  let stack: Change[] = [];
  for (const change of changes()) {
    if (change.status === 'declined') continue;
    if (change.undoes === undefined) stack = [...stack, change].slice(-5);
    else stack = stack.filter((other) => other.n !== change.undoes);
  }
  return stack;
});

export const saving = computed(() => changes().some((change) => change.status === 'pending'));

const send = (change: Change) => {
  if (change.field === 'title') return renameTask(change.id, change.value);
  if (change.field === 'done') return setDone(change.id, change.value);
  return change.value ? deleteTask(change.id) : restoreTask(change.id);
};

const failure = (change: Change) => {
  const name = `"${change.label}"`;
  if (change.field === 'title') return `could not rename ${name}`;
  if (change.field === 'done') return `could not mark ${name} ${change.value ? 'done' : 'not done'}`;
  return `could not ${change.value ? 'delete' : 'restore'} ${name}`;
};

const settle = (n: number, status: Change['status']) =>
  changes(changes().map((change) => (change.n === n ? { ...change, status, mark: counter.reads } : change)));

const save = action(async (change: Change) => {
  try {
    await send(change);
  } catch (error) {
    settle(change.n, 'declined');
    message(`${failure(change)}: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  settle(change.n, 'accepted');
  loaded.reload();
});

// The server's task as last read; a restored one that is not read yet comes from its restore
const serverTask = (id: number): Task | undefined =>
  loaded()?.rows.find((task) => task.id === id) ??
  changes().findLast((change) => change.id === id && change.field === 'deleted')?.server;

const make = (id: number, edit: Edit, label: string, server: Task, undoes?: number) => {
  const under = visible()
    .filter((other) => sameKey(other, { id, field: edit.field }))
    .map((other) => other.n);
  const change: Change = {
    ...edit,
    n: ++counter.changes,
    id,
    status: 'pending',
    mark: 0,
    under,
    server,
    label,
    undoes,
  };
  message('');
  changes([...changes(), change]);
  save(change);
};

const change = (id: number, edit: (task: Task) => Edit | undefined) => {
  const task = shown().find((other) => other.id === id);
  const server = serverTask(id);
  if (!task || !server) return;
  const made = edit(task);
  if (made) make(id, made, task.title, server);
};

export const toggle = (id: number) => change(id, (task) => ({ field: 'done', value: !task.done }));
export const remove = (id: number) => change(id, () => ({ field: 'deleted', value: true }));
export const rename = (id: number, title: string) =>
  change(id, (task) => (title && title !== task.title ? { field: 'title', value: title } : undefined));

export const undo = () => {
  const target = undoable().at(-1);
  if (!target) return;
  const { id } = target;
  if (target.field === 'deleted') {
    make(id, { field: 'deleted', value: false }, revived(target.server).title, target.server, target.n);
    return;
  }
  const server = serverTask(id) ?? target.server;
  const label = shown().find((task) => task.id === id)?.title ?? server.title;
  const before = changes().findLast((other) => target.under.includes(other.n) && other.status !== 'declined');
  const edit: Edit =
    target.field === 'title'
      ? { field: 'title', value: before?.field === 'title' ? before.value : target.server.title }
      : { field: 'done', value: before?.field === 'done' ? before.value : target.server.done };
  make(id, edit, label, server, target.n);
};

// A read that fails once the tasks are on the page was one that followed a save
effect(() => {
  const error = loaded.error();
  if (error && untrack(() => loaded()) !== undefined) message(`could not reload: ${error.message}`);
});
