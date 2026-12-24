// The state behind the page, kept in plain objects so that a handler always reads the latest of it.
// What a row shows = the last list read, with every change not yet covered by a read laid over it in click order.
import { deleteTask, fetchTasks, renameTask, restoreTask, setDone } from './api.js';
import type { Task } from './api.js';

type Value =
  | { field: 'title'; value: string }
  | { field: 'done'; value: boolean }
  | { field: 'deleted'; value: boolean };

interface Change {
  id: number;
  set: Value;
  /** what the field showed when the change was made */
  before: Value;
  /** the change to the same field of the same task that came before */
  prev: Change | undefined;
  /** for an undo: the change it takes back */
  undoes: Change | undefined;
  declined: boolean;
  /** once accepted: the first read that was asked after it */
  readBy: number | undefined;
}

interface State {
  title: string;
  done: boolean;
  deleted: boolean;
}

export interface Row {
  id: number;
  title: string;
  done: boolean;
  /** what the editor holds, or null when it is closed */
  draft: string | null;
}

export interface View {
  status: 'loading' | 'ready' | 'error';
  error: string;
  rows: Row[];
  undo: number;
  saving: boolean;
  message: string;
}

export const initialView: View = { status: 'loading', error: '', rows: [], undo: 0, saving: false, message: '' };

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

function apply(task: State, set: Value): void {
  if (set.field === 'title') task.title = set.value;
  else if (set.field === 'done') task.done = set.value;
  else task.deleted = set.value;
}

function save(id: number, set: Value): Promise<unknown> {
  if (set.field === 'title') return renameTask(id, set.value);
  if (set.field === 'done') return setDone(id, set.value);
  return set.value ? deleteTask(id) : restoreTask(id);
}

function refusal(title: string, set: Value): string {
  const name = `"${title}"`;
  if (set.field === 'title') return `could not rename ${name}`;
  if (set.field === 'done') return `could not mark ${name} ${set.value ? 'done' : 'not done'}`;
  return `could not ${set.value ? 'delete' : 'restore'} ${name}`;
}

/** what the field showed before `change`, as it would be had no declined change been made */
function valueBefore(change: Change): Value {
  let earliest = change;
  while (earliest.prev?.declined) earliest = earliest.prev;
  return earliest.before;
}

export function createModel(show: (view: View) => void) {
  let status: View['status'] = 'loading';
  let loadError = '';
  let message = '';
  let saving = 0;
  let asked = 0;
  let answered = 0;
  /** the ids in the last list read */
  let listed = new Set<number>();
  /** every task ever read, as last known, so that a deleted one can come back */
  const known = new Map<number, Task>();
  /** changes still laid over the list read */
  let overlay: Change[] = [];
  /** every change and undo, in click order */
  const log: Change[] = [];
  const drafts = new Map<number, string>();

  function state(id: number): State | undefined {
    const task = known.get(id);
    if (!task) return undefined;
    const result = { title: task.title, done: task.done, deleted: !listed.has(id) };
    for (const change of overlay) if (change.id === id) apply(result, change.set);
    return result;
  }

  function undoable(): Change[] {
    const stack: Change[] = [];
    for (const change of log) {
      if (change.declined) continue;
      if (change.undoes) {
        const at = stack.indexOf(change.undoes);
        if (at >= 0) stack.splice(at, 1);
      } else {
        stack.push(change);
        if (stack.length > 5) stack.shift();
      }
    }
    return stack;
  }

  function publish(): void {
    const rows: Row[] = [];
    for (const id of [...known.keys()].sort((a, b) => a - b)) {
      const task = state(id);
      if (task && !task.deleted) {
        rows.push({ id, title: task.title, done: task.done, draft: drafts.get(id) ?? null });
      }
    }
    show({ status, error: loadError, rows, undo: undoable().length, saving: saving > 0, message });
  }

  /** drops the changes a read has covered; one never goes before an earlier one of the same field */
  function retire(read: number): void {
    const held = new Set<string>();
    overlay = overlay.filter((change) => {
      const key = `${change.id} ${change.set.field}`;
      if (held.has(key) || change.readBy === undefined || change.readBy > read) {
        held.add(key);
        return true;
      }
      const task = known.get(change.id);
      if (task && !listed.has(change.id) && change.set.field !== 'deleted') {
        known.set(change.id, { ...task, [change.set.field]: change.set.value });
      }
      return false;
    });
  }

  function read(): void {
    const number = ++asked;
    fetchTasks().then(
      (tasks) => {
        // an answer older than the one shown says nothing new
        if (number < answered) return;
        answered = number;
        status = 'ready';
        listed = new Set(tasks.map((task) => task.id));
        for (const task of tasks) known.set(task.id, task);
        retire(number);
        publish();
      },
      (error: unknown) => {
        if (status === 'ready') {
          message = `could not reload: ${reason(error)}`;
        } else {
          status = 'error';
          loadError = reason(error);
        }
        publish();
      },
    );
  }

  function make(id: number, set: Value, undoes?: Change): void {
    const task = state(id);
    if (!task) return;
    let prev: Change | undefined;
    for (let i = log.length - 1; i >= 0 && !prev; i--) {
      const other = log[i];
      if (other && !other.declined && other.id === id && other.set.field === set.field) prev = other;
    }
    const before = { field: set.field, value: task[set.field] } as Value;
    const change: Change = { id, set, before, prev, undoes, declined: false, readBy: undefined };
    const title = task.title;
    log.push(change);
    overlay.push(change);
    message = '';
    saving++;
    publish();
    save(id, set).then(
      () => {
        saving--;
        change.readBy = asked + 1;
        read();
        publish();
      },
      (error: unknown) => {
        saving--;
        change.declined = true;
        overlay = overlay.filter((other) => other !== change);
        // a read may already have covered what was waiting behind this one
        retire(answered);
        message = `${refusal(title, set)}: ${reason(error)}`;
        publish();
      },
    );
  }

  return {
    load: read,
    retry(): void {
      status = 'loading';
      publish();
      read();
    },
    toggle(id: number): void {
      const task = state(id);
      if (task) make(id, { field: 'done', value: !task.done });
    },
    remove(id: number): void {
      make(id, { field: 'deleted', value: true });
    },
    undo(): void {
      const target = undoable().at(-1);
      if (target) make(target.id, valueBefore(target), target);
    },
    edit(id: number): void {
      const task = state(id);
      if (!task || drafts.has(id)) return;
      drafts.set(id, task.title);
      publish();
    },
    type(id: number, text: string): void {
      drafts.set(id, text);
      publish();
    },
    cancel(id: number): void {
      drafts.delete(id);
      publish();
    },
    save(id: number): void {
      const draft = drafts.get(id);
      if (draft === undefined) return;
      drafts.delete(id);
      const title = draft.trim();
      if (title && title !== state(id)?.title) make(id, { field: 'title', value: title });
      else publish();
    },
  };
}
