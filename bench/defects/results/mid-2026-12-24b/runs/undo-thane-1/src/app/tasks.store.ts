import { action, computed, effect, signal } from 'thane';
import { deleteTask, fetchTasks, renameTask, restoreTask, setDone, type Task } from '../api.js';

type Value = string | boolean;
type Field = 'title' | 'done' | 'deleted';
type Change = {
  seq: number;
  id: number;
  field: Field;
  value: Value;
  before: Value;
  /** the change of the same task and field whose value this one replaced */
  prior: number | undefined;
  /** for an undo, the change it takes back */
  undoes: number | undefined;
  /** the title the task showed before this change */
  name: string;
  state: 'saving' | 'accepted' | 'declined';
  /** the first read that was asked after the save was accepted */
  readAfter: number;
};

const changes = signal<Change[]>([]);
export const message = signal('');

// Plain memory of what the server answered, filled by the load
const known = new Map<number, Task>();
let asked = 0;
let read: { seq: number; list: Task[] } | undefined;

export const server = computed(async () => {
  const seq = ++asked;
  try {
    const list = await fetchTasks();
    if (!read || seq > read.seq) {
      read = { seq, list };
      for (const task of list) known.set(task.id, task);
    }
    return { ...read, failure: undefined };
  } catch (error) {
    if (!read) throw error;
    return { ...read, failure: error as Error };
  }
});

effect(() => {
  const failure = server()?.failure;
  if (failure) message(`could not reload: ${failure.message}`);
});

const keyOf = (change: Change) => `${change.id} ${change.field}`;

/** The changes that still show over what was read: not yet read back, or newer than one that is not */
const overlays = computed(() => {
  const readSeq = server()?.seq ?? 0;
  const held = new Set<string>();
  return changes().filter((change) => {
    if (change.state === 'declined') return false;
    const confirmed = change.state === 'accepted' && readSeq >= change.readAfter;
    if (confirmed && !held.has(keyOf(change))) return false;
    held.add(keyOf(change));
    return true;
  });
});

const apply = (task: Task, list: Change[]): Task =>
  list.reduce((row, change) => (change.id === row.id ? { ...row, [change.field]: change.value } : row), task);

/** a task the last read does not have: what was last read of it, with every change made to it */
const absent = (id: number): Task =>
  apply(
    known.get(id)!,
    changes().filter((change) => change.state !== 'declined'),
  );

export const shown = computed(() => {
  const list = server()?.list ?? [];
  const over = overlays();
  const deleted = new Map<number, boolean>();
  for (const change of over) if (change.field === 'deleted') deleted.set(change.id, change.value as boolean);
  const rows = list.filter((task) => !deleted.get(task.id)).map((task) => apply(task, over));
  for (const [id, gone] of deleted) {
    if (!gone && !list.some((task) => task.id === id)) rows.push(absent(id));
  }
  return rows.sort((a, b) => a.id - b.id);
});

/** what Undo can take back, oldest first: the clicks replayed, as if the declined ones were never made */
export const undoable = computed(() => {
  let stack: Change[] = [];
  for (const change of changes()) {
    if (change.state === 'declined') continue;
    if (change.undoes === undefined) stack = [...stack, change].slice(-5);
    else stack = stack.filter((entry) => entry.seq !== change.undoes);
  }
  return stack;
});

export const saving = computed(() => changes().some((change) => change.state === 'saving'));

const send = (change: Change): Promise<unknown> => {
  if (change.field === 'title') return renameTask(change.id, change.value as string);
  if (change.field === 'done') return setDone(change.id, change.value as boolean);
  return change.value ? deleteTask(change.id) : restoreTask(change.id);
};

const refusal = (change: Change) => {
  const name = `"${change.name}"`;
  if (change.field === 'title') return `could not rename ${name}`;
  if (change.field === 'done') return `could not mark ${name} ${change.value ? 'done' : 'not done'}`;
  return `could not ${change.value ? 'delete' : 'restore'} ${name}`;
};

const settle = (seq: number, state: Change['state'], readAfter: number) =>
  changes(changes().map((change) => (change.seq === seq ? { ...change, state, readAfter } : change)));

export const save = action(async (change: Change) => {
  try {
    await send(change);
  } catch (error) {
    settle(change.seq, 'declined', 0);
    message(`${refusal(change)}: ${(error as Error).message}`);
    return;
  }
  settle(change.seq, 'accepted', asked + 1);
  server.reload();
});

let made = 0;
const make = (id: number, field: Field, value: Value, before: Value, name: string, undoes?: number) => {
  const prior = changes().findLast(
    (change) => change.id === id && change.field === field && change.state !== 'declined',
  )?.seq;
  const change: Change = {
    seq: ++made,
    id,
    field,
    value,
    before,
    prior,
    undoes,
    name,
    state: 'saving',
    readAfter: 0,
  };
  message('');
  changes([...changes(), change]);
  save(change);
};

const row = (id: number) => shown().find((task) => task.id === id);

export const toggle = (id: number) => {
  const task = row(id);
  if (task) make(id, 'done', !task.done, task.done, task.title);
};

export const remove = (id: number) => {
  const task = row(id);
  if (task) make(id, 'deleted', true, false, task.title);
};

export const rename = (id: number, typed: string) => {
  const task = row(id);
  const title = typed.trim();
  if (task && title && title !== task.title) make(id, 'title', title, task.title, task.title);
};

/** the value a change replaced, passing over the values of changes that were declined since */
const replaced = (change: Change): Value => {
  const prior = changes().find((other) => other.seq === change.prior);
  return prior?.state === 'declined' ? replaced(prior) : change.before;
};

export const undo = () => {
  const target = undoable().at(-1);
  if (!target) return;
  const { id, field } = target;
  const task = row(id) ?? absent(id);
  make(id, field, replaced(target), target.value, task.title, target.seq);
};
