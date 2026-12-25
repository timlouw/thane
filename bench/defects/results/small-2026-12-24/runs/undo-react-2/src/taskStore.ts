import { deleteTask, fetchTasks, renameTask, restoreTask, setDone, type Task } from './api.js';

type Phase = 'loading' | 'loaded' | 'failed';
type Before = { title: string; done: boolean };
type Edit =
  | { kind: 'rename'; title: string }
  | { kind: 'done'; done: boolean }
  | { kind: 'delete' }
  | { kind: 'restore' };
type Change = Edit & {
  seq: number;
  taskId: number;
  /** the task as it showed before this change (for a restore: as it was when it was deleted) */
  before: Before;
  /** the title the task showed before this change, for messages */
  shownTitle: string;
  status: 'pending' | 'accepted' | 'declined';
  /** the clock tick at which the server accepted it; 0 until then */
  acceptedAt: number;
  /** for an undo: the change it takes back */
  undoes: Change | null;
};

export type Snapshot = {
  phase: Phase;
  failure: string;
  rows: Task[];
  count: string;
  undoCount: number;
  saving: boolean;
  message: string;
};

const UNDO_LIMIT = 5;

/** which parts of a task a change sets */
const TOUCHES: Record<Edit['kind'], ('title' | 'done' | 'visible')[]> = {
  rename: ['title'],
  done: ['done'],
  delete: ['visible'],
  restore: ['title', 'done', 'visible'],
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function verb(change: Change): string {
  switch (change.kind) {
    case 'rename':
      return `rename "${change.shownTitle}"`;
    case 'done':
      return change.done ? `mark "${change.shownTitle}" done` : `mark "${change.shownTitle}" not done`;
    case 'delete':
      return `delete "${change.shownTitle}"`;
    case 'restore':
      return `restore "${change.shownTitle}"`;
  }
}

export function createTaskStore() {
  let phase: Phase = 'loading';
  let failure = '';
  let message = '';
  /** the last list read from the server */
  let base: Task[] = [];
  /** changes the last list read does not yet reflect, in the order they were made */
  let changes: Change[] = [];
  /** the changes Undo can take back, oldest first */
  let undoable: Change[] = [];
  let inAir = 0;
  let clock = 0;
  /** the clock tick of the list read that was last applied */
  let readApplied = 0;
  let started = false;
  const listeners = new Set<() => void>();

  /** the rows: the last list read with the changes laid over it, in the order of their ids */
  function rows(): Task[] {
    const shown = new Map<number, Task & { visible: boolean }>();
    for (const task of base) shown.set(task.id, { ...task, visible: true });
    for (const change of changes) {
      if (change.kind === 'restore') {
        shown.set(change.taskId, {
          id: change.taskId,
          title: change.before.title,
          done: change.before.done,
          visible: true,
        });
        continue;
      }
      const task = shown.get(change.taskId);
      if (!task) continue;
      if (change.kind === 'rename') task.title = change.title;
      else if (change.kind === 'done') task.done = change.done;
      else task.visible = false;
    }
    return [...shown.values()]
      .filter((task) => task.visible)
      .map(({ id, title, done }) => ({ id, title, done }))
      .sort((a, b) => a.id - b.id);
  }

  function snapshot(): Snapshot {
    const shown = phase === 'loaded' ? rows() : [];
    const done = shown.filter((task) => task.done).length;
    return {
      phase,
      failure,
      rows: shown,
      count: `${done} of ${shown.length} done`,
      undoCount: undoable.length,
      saving: inAir > 0,
      message,
    };
  }

  let current: Snapshot = snapshot();

  function publish() {
    current = snapshot();
    for (const listener of listeners) listener();
  }

  function keepLimit() {
    while (undoable.length > UNDO_LIMIT) undoable.shift();
  }

  function send(change: Change) {
    const call: Promise<unknown> =
      change.kind === 'rename'
        ? renameTask(change.taskId, change.title)
        : change.kind === 'done'
          ? setDone(change.taskId, change.done)
          : change.kind === 'delete'
            ? deleteTask(change.taskId)
            : restoreTask(change.taskId);
    call.then(
      () => accepted(change),
      (error: unknown) => declined(change, errorMessage(error)),
    );
  }

  function record(
    edit: Edit,
    taskId: number,
    before: Before,
    shownTitle: string,
    undoes: Change | null,
  ): Change {
    const change: Change = {
      ...edit,
      seq: ++clock,
      taskId,
      before,
      shownTitle,
      status: 'pending',
      acceptedAt: 0,
      undoes,
    };
    changes.push(change);
    inAir++;
    message = '';
    send(change);
    return change;
  }

  function accepted(change: Change) {
    inAir--;
    change.status = 'accepted';
    change.acceptedAt = ++clock;
    askRead();
    publish();
  }

  function declined(change: Change, reason: string) {
    inAir--;
    change.status = 'declined';
    changes = changes.filter((other) => other !== change);
    undoable = undoable.filter((other) => other !== change);
    const taken = change.undoes;
    if (taken && taken.status !== 'declined') {
      undoable.push(taken);
      undoable.sort((a, b) => a.seq - b.seq);
      keepLimit();
    }
    message = `could not ${verb(change)}: ${reason}`;
    publish();
  }

  /** a list read issued after a save was accepted reflects it: the change is no longer laid over the list */
  function supersede(reflected: Change) {
    const fields = TOUCHES[reflected.kind];
    changes = changes.filter(
      (other) =>
        !(
          other.taskId === reflected.taskId &&
          other.seq <= reflected.seq &&
          TOUCHES[other.kind].some((field) => fields.includes(field))
        ),
    );
  }

  function applyRead(asked: number, list: Task[]) {
    if (asked < readApplied) return;
    readApplied = asked;
    base = list;
    phase = 'loaded';
    failure = '';
    const reflected = changes.filter((change) => change.status === 'accepted' && change.acceptedAt < asked);
    for (const change of reflected) supersede(change);
    publish();
  }

  function failRead(asked: number, reason: string) {
    if (asked < readApplied) return;
    if (phase === 'loading') {
      phase = 'failed';
      failure = `tasks error: ${reason}`;
    } else if (asked > readApplied) {
      message = `could not reload: ${reason}`;
    }
    publish();
  }

  function askRead() {
    const asked = ++clock;
    fetchTasks().then(
      (list) => applyRead(asked, list),
      (error: unknown) => failRead(asked, errorMessage(error)),
    );
  }

  function load() {
    phase = 'loading';
    failure = '';
    askRead();
    publish();
  }

  function start() {
    if (started) return;
    started = true;
    load();
  }

  function retry() {
    if (phase === 'failed') load();
  }

  function rename(taskId: number, text: string) {
    const shown = rows().find((task) => task.id === taskId);
    const title = text.trim();
    if (!shown || title === '' || title === shown.title) return;
    const change = record(
      { kind: 'rename', title },
      taskId,
      { title: shown.title, done: shown.done },
      shown.title,
      null,
    );
    undoable.push(change);
    keepLimit();
    publish();
  }

  function toggle(taskId: number) {
    const shown = rows().find((task) => task.id === taskId);
    if (!shown) return;
    const change = record(
      { kind: 'done', done: !shown.done },
      taskId,
      { title: shown.title, done: shown.done },
      shown.title,
      null,
    );
    undoable.push(change);
    keepLimit();
    publish();
  }

  function remove(taskId: number) {
    const shown = rows().find((task) => task.id === taskId);
    if (!shown) return;
    const change = record(
      { kind: 'delete' },
      taskId,
      { title: shown.title, done: shown.done },
      shown.title,
      null,
    );
    undoable.push(change);
    keepLimit();
    publish();
  }

  function undo() {
    const taken = undoable.pop();
    if (!taken) return;
    const shown = rows().find((task) => task.id === taken.taskId);
    const now: Before = shown ? { title: shown.title, done: shown.done } : taken.before;
    const title = shown ? shown.title : taken.before.title;
    if (taken.kind === 'rename') {
      record({ kind: 'rename', title: taken.before.title }, taken.taskId, now, title, taken);
    } else if (taken.kind === 'done') {
      record({ kind: 'done', done: taken.before.done }, taken.taskId, now, title, taken);
    } else if (taken.kind === 'delete') {
      record({ kind: 'restore' }, taken.taskId, taken.before, taken.before.title, taken);
    }
    publish();
  }

  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
  const getSnapshot = () => current;

  return { subscribe, getSnapshot, start, retry, rename, toggle, remove, undo };
}
