import { deleteTask, fetchTasks, renameTask, restoreTask, setDone } from './api.js';
import type { Task } from './api.js';

type Value =
  | { field: 'title'; value: string }
  | { field: 'done'; value: boolean }
  | { field: 'deleted'; value: boolean };

/** One saved change (a user's change or an undo of one), laid over the server's list until a later read covers it. */
interface Op {
  id: number;
  set: Value;
  /** what the field showed before; moves back when the change it came from is declined */
  before: Value;
  /** the number of the read asked once the save was accepted; null while the save is in the air */
  read: number | null;
}

/** A click that counts for undo: a change, or the undo of one */
interface Click {
  op: Op;
  undoes: Op | null;
}

export type Load = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready' };

export interface Snapshot {
  load: Load;
  rows: Task[];
  undoable: number;
  saving: boolean;
  message: string;
}

const UNDO_LIMIT = 5;
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

function apply(task: Task, set: Value): Task {
  if (set.field === 'title') return { ...task, title: set.value };
  if (set.field === 'done') return { ...task, done: set.value };
  return task;
}

function send(id: number, set: Value): Promise<unknown> {
  if (set.field === 'title') return renameTask(id, set.value);
  if (set.field === 'done') return setDone(id, set.value);
  return set.value ? deleteTask(id) : restoreTask(id);
}

function failure(title: string, set: Value): string {
  if (set.field === 'title') return `could not rename "${title}"`;
  if (set.field === 'done') return `could not mark "${title}" ${set.value ? 'done' : 'not done'}`;
  return `could not ${set.value ? 'delete' : 'restore'} "${title}"`;
}

export function createStore() {
  let load: Load = { status: 'loading' };
  let message = '';
  /** the ids in the latest applied read */
  let listed = new Set<number>();
  /** each task as last read, kept after it is deleted so that it can be shown restored */
  const known = new Map<number, Task>();
  let ops: Op[] = [];
  let clicks: Click[] = [];
  let asked = 0;
  let applied = 0;
  let started = false;
  const listeners = new Set<() => void>();

  /** the task with every change laid over it, whether or not it is deleted */
  function current(id: number): Task | undefined {
    const task = known.get(id);
    return task && ops.reduce((shown, op) => (op.id === id ? apply(shown, op.set) : shown), task);
  }

  /** the task as its row shows it, or null when it has no row */
  function show(id: number): Task | null {
    let present = listed.has(id);
    for (const op of ops) if (op.id === id && op.set.field === 'deleted') present = !op.set.value;
    return present ? (current(id) ?? null) : null;
  }

  function undoStack(): Op[] {
    let stack: Op[] = [];
    for (const { op, undoes } of clicks) {
      if (undoes) stack = stack.filter((one) => one !== undoes);
      else stack = [...stack, op].slice(-UNDO_LIMIT);
    }
    return stack;
  }

  function take(): Snapshot {
    const rows = [...known.keys()]
      .sort((a, b) => a - b)
      .map(show)
      .filter((task) => task !== null);
    return { load, rows, undoable: undoStack().length, saving: ops.some((op) => op.read === null), message };
  }

  let snapshot = take();
  function emit() {
    snapshot = take();
    for (const listener of listeners) listener();
  }

  /** Drops the changes the applied read covers. One stays while an earlier one of the same field is not covered. */
  function settle() {
    const held = new Set<string>();
    ops = ops.filter((op) => {
      const key = `${op.id}:${op.set.field}`;
      if (!held.has(key) && op.read !== null && op.read <= applied) {
        const task = known.get(op.id);
        if (task && !listed.has(op.id)) known.set(op.id, apply(task, op.set));
        return false;
      }
      held.add(key);
      return true;
    });
  }

  function accept(number: number, tasks: Task[]) {
    if (number <= applied) return;
    applied = number;
    listed = new Set(tasks.map((task) => task.id));
    for (const task of tasks) known.set(task.id, task);
    settle();
  }

  function firstLoad() {
    const number = ++asked;
    fetchTasks().then(
      (tasks) => {
        accept(number, tasks);
        load = { status: 'ready' };
        emit();
      },
      (error: unknown) => {
        load = { status: 'error', message: reason(error) };
        emit();
      },
    );
  }

  function reread(): number {
    const number = ++asked;
    fetchTasks().then(
      (tasks) => {
        accept(number, tasks);
        emit();
      },
      (error: unknown) => {
        message = `could not reload: ${reason(error)}`;
        emit();
      },
    );
    return number;
  }

  function declined(op: Op, title: string, error: unknown) {
    const later = ops.slice(ops.indexOf(op) + 1).find((one) => one.id === op.id && one.set.field === op.set.field);
    if (later) later.before = op.before;
    ops = ops.filter((one) => one !== op);
    clicks = clicks.filter((click) => click.op !== op);
    message = `${failure(title, op.set)}: ${reason(error)}`;
    settle();
    emit();
  }

  function make(id: number, set: Value, undoes: Op | null) {
    const task = current(id);
    if (!task) return;
    const before: Value =
      set.field === 'title'
        ? { field: 'title', value: task.title }
        : set.field === 'done'
          ? { field: 'done', value: task.done }
          : { field: 'deleted', value: !set.value };
    const op: Op = { id, set, before, read: null };
    ops.push(op);
    clicks.push({ op, undoes });
    message = '';
    emit();
    send(id, set).then(
      () => {
        op.read = reread();
        emit();
      },
      (error: unknown) => declined(op, task.title, error),
    );
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    snapshot: () => snapshot,
    start() {
      if (started) return;
      started = true;
      firstLoad();
    },
    retry() {
      if (load.status !== 'error') return;
      load = { status: 'loading' };
      emit();
      firstLoad();
    },
    toggle(id: number) {
      const task = show(id);
      if (task) make(id, { field: 'done', value: !task.done }, null);
    },
    remove(id: number) {
      if (show(id)) make(id, { field: 'deleted', value: true }, null);
    },
    rename(id: number, draft: string) {
      const title = draft.trim();
      const task = show(id);
      if (task && title !== '' && title !== task.title) make(id, { field: 'title', value: title }, null);
    },
    undo() {
      const last = undoStack().at(-1);
      if (last) make(last.id, last.before, last);
    },
  };
}
