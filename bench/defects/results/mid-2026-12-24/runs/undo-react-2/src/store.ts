import { deleteTask, fetchTasks, renameTask, restoreTask, setDone } from './api.js';
import type { Task } from './api.js';

type Edit =
  | { field: 'title'; value: string }
  | { field: 'done'; value: boolean }
  | { field: 'deleted'; value: boolean };

/** one click that changes a task: a change, or the undo of one */
type Op = Edit & {
  id: number;
  /** what the task showed in this field before the click */
  before: string | boolean;
  /** the title the task showed before the click */
  name: string;
  /** the change this click takes back, when it is an undo */
  undoes: Op | null;
  /** the last read had the task when the click was made */
  wasRead: boolean;
  status: 'pending' | 'accepted' | 'declined';
  /** how many reads had been asked when the save was accepted */
  readsAtAccept: number;
  /** a read asked after the save has arrived, and no earlier save of this field still covers it */
  folded: boolean;
};

export type Snapshot = {
  phase: 'loading' | 'failed' | 'ready';
  loadError: string;
  rows: Task[];
  undoCount: number;
  saving: boolean;
  message: string;
};

const UNDO_LIMIT = 5;

function apply(task: Task, edit: Edit): Task {
  if (edit.field === 'title') return { ...task, title: edit.value };
  if (edit.field === 'done') return { ...task, done: edit.value };
  return task;
}

const sameField = (a: Op, b: Op) => a.id === b.id && a.field === b.field;
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

function send(op: Op): Promise<unknown> {
  if (op.field === 'title') return renameTask(op.id, op.value);
  if (op.field === 'done') return setDone(op.id, op.value);
  return op.value ? deleteTask(op.id) : restoreTask(op.id);
}

function refusal(op: Op): string {
  const name = `"${op.name}"`;
  if (op.field === 'title') return `could not rename ${name}`;
  if (op.field === 'done') return `could not mark ${name} ${op.value ? 'done' : 'not done'}`;
  return `could not ${op.value ? 'delete' : 'restore'} ${name}`;
}

export function createStore() {
  /** the latest list read, or null before the first answer */
  let base: Map<number, Task> | null = null;
  /** every task ever read, for a row that must come back */
  const known = new Map<number, Task>();
  const ops: Op[] = [];
  let loadError: string | null = null;
  let message = '';
  let started = false;
  let readsAsked = 0;
  let readApplied = 0;
  const listeners = new Set<() => void>();

  const live = () => ops.filter((op) => op.status !== 'declined');

  /** the task as it would show if not deleted */
  function look(id: number): Task | undefined {
    let task = base?.get(id) ?? known.get(id);
    if (!task) return undefined;
    for (const op of live()) if (op.id === id && !op.folded) task = apply(task, op);
    return task;
  }

  function rows(): Task[] {
    if (!base) return [];
    const present = new Set(base.keys());
    for (const op of live()) {
      if (op.folded || op.field !== 'deleted') continue;
      if (op.value) present.delete(op.id);
      else present.add(op.id);
    }
    return [...present].sort((a, b) => a - b).flatMap((id) => look(id) ?? []);
  }

  /** the changes undo can take back, oldest first: the clicks replayed without the declined ones */
  function undoable(): Op[] {
    const stack: Op[] = [];
    for (const op of live()) {
      if (op.undoes) {
        const at = stack.indexOf(op.undoes);
        if (at >= 0) stack.splice(at, 1);
      } else {
        stack.push(op);
        if (stack.length > UNDO_LIMIT) stack.shift();
      }
    }
    return stack;
  }

  function takeSnapshot(): Snapshot {
    return {
      phase: base ? 'ready' : loadError === null ? 'loading' : 'failed',
      loadError: loadError ?? '',
      rows: rows(),
      undoCount: undoable().length,
      saving: ops.some((op) => op.status === 'pending'),
      message,
    };
  }

  let snapshot = takeSnapshot();

  function emit() {
    snapshot = takeSnapshot();
    for (const listener of listeners) listener();
  }

  function fold() {
    const blocked: Op[] = [];
    for (const op of live()) {
      if (op.folded) continue;
      const confirmed = op.status === 'accepted' && readApplied > op.readsAtAccept;
      if (!confirmed || blocked.some((other) => sameField(other, op))) {
        blocked.push(op);
        continue;
      }
      op.folded = true;
      // A task the read left out keeps what was saved, should it come back.
      const kept = known.get(op.id);
      if (kept && !base?.has(op.id)) known.set(op.id, apply(kept, op));
    }
  }

  async function read() {
    const number = ++readsAsked;
    try {
      const tasks = await fetchTasks();
      if (number < readApplied) return;
      readApplied = number;
      base = new Map(tasks.map((task) => [task.id, task]));
      for (const task of tasks) known.set(task.id, task);
      fold();
    } catch (error) {
      if (base) message = `could not reload: ${reason(error)}`;
      else loadError = reason(error);
    }
    emit();
  }

  function declined(op: Op, why: string) {
    op.status = 'declined';
    // The next click on this field now follows what came before the declined one.
    const next = live().find((other) => sameField(other, op) && ops.indexOf(other) > ops.indexOf(op));
    if (next) next.before = op.before;
    // A list read without the task cannot be right about a delete that was declined.
    const kept = known.get(op.id);
    const otherDelete = live().some((other) => sameField(other, op) && !other.folded);
    if (op.field === 'deleted' && op.value && op.wasRead && kept && !otherDelete) base?.set(op.id, kept);
    message = `${refusal(op)}: ${why}`;
    fold();
    emit();
  }

  async function save(op: Op) {
    try {
      await send(op);
    } catch (error) {
      declined(op, reason(error));
      return;
    }
    op.status = 'accepted';
    op.readsAtAccept = readsAsked;
    void read();
    emit();
  }

  function make(id: number, edit: Edit, before: string | boolean, undoes: Op | null) {
    const task = look(id);
    if (!task) return;
    const op: Op = {
      ...edit,
      id,
      before,
      name: task.title,
      undoes,
      wasRead: base?.has(id) ?? false,
      status: 'pending',
      readsAtAccept: 0,
      folded: false,
    };
    ops.push(op);
    message = '';
    emit();
    void save(op);
  }

  const shown = (id: number) => snapshot.rows.find((task) => task.id === id);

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
      void read();
    },
    retry() {
      loadError = null;
      emit();
      void read();
    },
    toggle(id: number) {
      const task = shown(id);
      if (task) make(id, { field: 'done', value: !task.done }, task.done, null);
    },
    remove(id: number) {
      if (shown(id)) make(id, { field: 'deleted', value: true }, false, null);
    },
    rename(id: number, text: string) {
      const task = shown(id);
      const title = text.trim();
      if (task && title && title !== task.title) make(id, { field: 'title', value: title }, task.title, null);
    },
    undo() {
      const target = undoable().at(-1);
      if (!target) return;
      const task = look(target.id);
      if (!task) return;
      if (target.field === 'title') {
        make(target.id, { field: 'title', value: String(target.before) }, task.title, target);
      } else if (target.field === 'done') {
        make(target.id, { field: 'done', value: Boolean(target.before) }, task.done, target);
      } else {
        make(target.id, { field: 'deleted', value: false }, true, target);
      }
    },
  };
}
