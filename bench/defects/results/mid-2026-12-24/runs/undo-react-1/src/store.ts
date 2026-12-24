import { deleteTask, fetchTasks, renameTask, restoreTask, setDone } from './api.js';
import type { Task } from './api.js';

type Field = 'title' | 'done' | 'deleted';
type Value = string | boolean;

/** One save: a change the user made, or the undo of one. */
type Op = {
  id: number;
  field: Field;
  value: Value;
  /** what the field showed when the op was made */
  before: Value;
  /** the unconfirmed op on the same field that this one was made on top of */
  prev: Op | null;
  declined: boolean;
  /** number of the list read asked after the save was accepted */
  readNo: number | null;
};

type Click = { op: Op; undoes: Op | null };

export type Snapshot = {
  status: 'loading' | 'error' | 'ready';
  loadError: string;
  rows: Task[];
  undoable: number;
  saving: boolean;
  message: string;
};

const LIMIT = 5;
const text = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function createStore() {
  let status: Snapshot['status'] = 'loading';
  let loadError = '';
  let message = '';
  let pending = 0;
  let started = false;
  let asked = 0;
  let applied = 0;
  /** the ids in the latest list read */
  let listed = new Set<number>();
  /** each task as last read or confirmed, kept after deletion so it can be restored */
  const known = new Map<number, Task>();
  /** ops not yet confirmed by a list read, oldest first */
  let live: Op[] = [];
  const clicks: Click[] = [];
  const listeners = new Set<() => void>();

  const key = (op: Op) => `${op.id}:${op.field}`;

  /** A task as the page would show it, whether or not its row is there. */
  function view(id: number): { task: Task; deleted: boolean } | null {
    const task = known.get(id);
    if (!task) return null;
    const shown = { ...task };
    let deleted = !listed.has(id);
    for (const op of live) {
      if (op.id !== id) continue;
      if (op.field === 'title') shown.title = op.value as string;
      else if (op.field === 'done') shown.done = op.value as boolean;
      else deleted = op.value as boolean;
    }
    return { task: shown, deleted };
  }

  function rows(): Task[] {
    const ids = new Set([...listed, ...live.map((op) => op.id)]);
    return [...ids]
      .sort((a, b) => a - b)
      .flatMap((id) => {
        const seen = view(id);
        return seen && !seen.deleted ? [seen.task] : [];
      });
  }

  /** The changes Undo can take back, as if no declined click had ever been made. */
  function undoStack(): Op[] {
    const stack: Op[] = [];
    for (const { op, undoes } of clicks) {
      if (op.declined) continue;
      if (undoes) {
        const at = stack.indexOf(undoes);
        if (at >= 0) stack.splice(at, 1);
      } else {
        stack.push(op);
        if (stack.length > LIMIT) stack.shift();
      }
    }
    return stack;
  }

  const take = (): Snapshot => ({
    status,
    loadError,
    rows: rows(),
    undoable: undoStack().length,
    saving: pending > 0,
    message,
  });
  let snapshot = take();

  function emit() {
    snapshot = take();
    listeners.forEach((listener) => listener());
  }

  /** Drops the ops a list read has confirmed, each field's in the order they were made. */
  function retire() {
    const blocked = new Set<string>();
    live = live.filter((op) => {
      if (!blocked.has(key(op)) && op.readNo !== null && op.readNo <= applied) {
        const task = known.get(op.id);
        // A task missing from the list keeps what was confirmed, for a later restore.
        if (task && !listed.has(op.id) && op.field !== 'deleted') {
          known.set(op.id, { ...task, [op.field]: op.value });
        }
        return false;
      }
      blocked.add(key(op));
      return true;
    });
  }

  function apply(readNo: number, tasks: Task[]) {
    applied = readNo;
    listed = new Set(tasks.map((task) => task.id));
    tasks.forEach((task) => known.set(task.id, task));
    retire();
  }

  function load() {
    const readNo = ++asked;
    status = 'loading';
    fetchTasks().then(
      (tasks) => {
        status = 'ready';
        apply(readNo, tasks);
        emit();
      },
      (error: unknown) => {
        status = 'error';
        loadError = text(error);
        emit();
      },
    );
  }

  function reload(): number {
    const readNo = ++asked;
    fetchTasks().then(
      (tasks) => {
        if (readNo < applied) return;
        apply(readNo, tasks);
        emit();
      },
      (error: unknown) => {
        message = `could not reload: ${text(error)}`;
        emit();
      },
    );
    return readNo;
  }

  function send(op: Op): Promise<unknown> {
    if (op.field === 'title') return renameTask(op.id, op.value as string);
    if (op.field === 'done') return setDone(op.id, op.value as boolean);
    return op.value ? deleteTask(op.id) : restoreTask(op.id);
  }

  function describe(op: Op, title: string): string {
    const name = `"${title}"`;
    if (op.field === 'title') return `could not rename ${name}`;
    if (op.field === 'done') return `could not mark ${name} ${op.value ? 'done' : 'not done'}`;
    return `could not ${op.value ? 'delete' : 'restore'} ${name}`;
  }

  function make(id: number, field: Field, value: Value, undoes: Op | null) {
    const seen = view(id);
    if (!seen) return;
    const { task } = seen;
    const prev = live.filter((op) => op.id === id && op.field === field).at(-1) ?? null;
    const before = field === 'deleted' ? seen.deleted : task[field];
    const op: Op = { id, field, value, before, prev, declined: false, readNo: null };
    live.push(op);
    clicks.push({ op, undoes });
    message = '';
    pending += 1;
    emit();
    send(op).then(
      () => {
        pending -= 1;
        op.readNo = reload();
        emit();
      },
      (error: unknown) => {
        pending -= 1;
        op.declined = true;
        live = live.filter((other) => other !== op);
        retire();
        message = `${describe(op, task.title)}: ${text(error)}`;
        emit();
      },
    );
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => snapshot,
    start() {
      if (started) return;
      started = true;
      load();
    },
    retry() {
      load();
      emit();
    },
    toggle(id: number) {
      const row = rows().find((task) => task.id === id);
      if (row) make(id, 'done', !row.done, null);
    },
    remove(id: number) {
      make(id, 'deleted', true, null);
    },
    rename(id: number, input: string) {
      const title = input.trim();
      const row = rows().find((task) => task.id === id);
      if (row && title !== '' && title !== row.title) make(id, 'title', title, null);
    },
    undo() {
      const target = undoStack().at(-1);
      if (!target) return;
      // What the field showed before the change, skipping changes since declined.
      let first = target;
      while (first.prev?.declined) first = first.prev;
      make(target.id, target.field, first.prev ? first.prev.value : first.before, target);
    },
  };
}
