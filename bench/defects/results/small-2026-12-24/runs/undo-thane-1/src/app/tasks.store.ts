import { action, computed, signal } from 'thane';
import { deleteTask, fetchTasks, renameTask, restoreTask, setDone, type Task } from '../api.js';

/** What every change has: its number, the row it is on, the row's title as it showed before, and the list it was made on */
type Common = {
  seq: number;
  id: number;
  label: string;
  base: Task[];
  /** the change this one takes back, when it is an Undo */
  undoes?: number;
};

export type Change = Common &
  (
    | { kind: 'done'; done: boolean }
    | { kind: 'title'; title: string }
    | { kind: 'delete' }
    | { kind: 'restore'; row: Task }
  );

/** The list read from the server, then every change not declined, in the order made: that is what the page shows */
const log = signal<Change[]>([]);
/** The numbers of the changes Undo can take back, oldest first: at most the five latest */
const stack = signal<number[]>([]);
/** The numbers of the saves in the air */
const airs = signal<number[]>([]);
/** What the page says after a save was declined, or a read after a save failed */
export const message = signal('');

let seq = 0;

export const todos = computed(async () => fetchTasks());

const apply = (rows: Task[], change: Change): Task[] => {
  switch (change.kind) {
    case 'done':
      return rows.map((row) => (row.id === change.id ? { ...row, done: change.done } : row));
    case 'title':
      return rows.map((row) => (row.id === change.id ? { ...row, title: change.title } : row));
    case 'delete':
      return rows.filter((row) => row.id !== change.id);
    case 'restore':
      return [...rows.filter((row) => row.id !== change.id), change.row].sort((a, b) => a.id - b.id);
  }
};

const fold = (base: Task[], changes: Change[]): Task[] => changes.reduce((rows, change) => apply(rows, change), base);

/** The rows the page shows */
export const rows = computed(() => fold(todos() ?? [], log()));
export const doneCount = computed(() => rows().filter((row) => row.done).length);
export const saving = computed(() => (airs().length > 0 ? 'saving' : ''));
export const undoable = computed(() => stack().length);

export const shownRow = (id: number): Task | undefined => rows().find((row) => row.id === id);

/** The row as it showed just before a change was made */
const before = (change: Change): Task | undefined =>
  fold(
    change.base,
    log().filter((other) => other.seq < change.seq),
  ).find((row) => row.id === change.id);

const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const send = (change: Change): Promise<unknown> => {
  switch (change.kind) {
    case 'done':
      return setDone(change.id, change.done);
    case 'title':
      return renameTask(change.id, change.title);
    case 'delete':
      return deleteTask(change.id);
    case 'restore':
      return restoreTask(change.id);
  }
};

const failure = (change: Change, reason: string): string => {
  switch (change.kind) {
    case 'done':
      return `could not mark "${change.label}" ${change.done ? 'done' : 'not done'}: ${reason}`;
    case 'title':
      return `could not rename "${change.label}": ${reason}`;
    case 'delete':
      return `could not delete "${change.label}": ${reason}`;
    case 'restore':
      return `could not restore "${change.label}": ${reason}`;
  }
};

/** A save the server declined: the change leaves the list, and an Undo it took back is in the stack again */
const declined = (change: Change, reason: string) => {
  log(log().filter((other) => other.seq !== change.seq));
  airs(airs().filter((number) => number !== change.seq));
  const undone = change.undoes;
  if (undone !== undefined && log().some((other) => other.seq === undone)) {
    stack([...stack(), undone].sort((a, b) => a - b));
  }
  message(failure(change, reason));
};

const run = action(async (change: Change) => {
  try {
    await send(change);
  } catch (error) {
    declined(change, reasonOf(error));
    return;
  }
  airs(airs().filter((number) => number !== change.seq));
  todos.reload();
  try {
    await todos.load();
  } catch (error) {
    message(`could not reload: ${reasonOf(error)}`);
  }
});

const commit = (change: Change) => {
  message('');
  log([...log(), change]);
  airs([...airs(), change.seq]);
  if (change.undoes === undefined) stack([...stack(), change.seq].slice(-5));
  void run(change);
};

const common = (id: number, label: string): Common => ({ seq: ++seq, id, label, base: todos() ?? [] });

export const toggleDone = (id: number) => {
  const row = shownRow(id);
  if (row) commit({ ...common(id, row.title), kind: 'done', done: !row.done });
};

export const renameRow = (id: number, title: string) => {
  const row = shownRow(id);
  const next = title.trim();
  if (row && next !== '' && next !== row.title) commit({ ...common(id, row.title), kind: 'title', title: next });
};

export const deleteRow = (id: number) => {
  const row = shownRow(id);
  if (row) commit({ ...common(id, row.title), kind: 'delete' });
};

export const undoLast = () => {
  const last = stack()[stack().length - 1];
  const change = log().find((other) => other.seq === last);
  if (change === undefined) return;
  const prior = before(change);
  if (prior === undefined) return;
  stack(stack().slice(0, -1));
  const label = shownRow(change.id)?.title ?? prior.title;
  const undoing = { seq: ++seq, id: change.id, label, base: todos() ?? [], undoes: change.seq };
  switch (change.kind) {
    case 'done':
      commit({ ...undoing, kind: 'done', done: prior.done });
      return;
    case 'title':
      commit({ ...undoing, kind: 'title', title: prior.title });
      return;
    case 'delete':
      commit({ ...undoing, label: prior.title, kind: 'restore', row: prior });
      return;
    case 'restore':
      return;
  }
};
