import { deleteTask, fetchTasks, renameTask, restoreTask, setDone } from './api.js';
import type { Task } from './api.js';

// The task list as a journal of changes. Every change (a user's, or an undo) sets one field of one task and is
// saved on its own. The page shows, for each field, the latest change that has not been declined; once a read
// that followed the change's save has arrived, the server's value is shown instead.

export type Action = 'rename' | 'done' | 'delete' | 'restore';
type Field = 'title' | 'done' | 'deleted';
type Status = 'pending' | 'accepted' | 'confirmed' | 'declined';
type Value = string | boolean;

interface Snapshot {
  title: string;
  done: boolean;
  deleted: boolean;
}

interface Entry {
  seq: number;
  id: number;
  action: Action;
  field: Field;
  value: Value;
  status: Status;
  /** the number of the list read that confirms this change: any read with a higher number was asked after its save */
  confirmBy: number;
  /** for an undo: the seq of the change it takes back */
  undoOf: number | null;
  /** what the server showed for the task when the change was made: the fallback for the value before it */
  snapshot: Snapshot;
  /** the title the task showed before this change, for messages */
  titleBefore: string;
}

export interface Row {
  id: number;
  title: string;
  done: boolean;
}

export interface View {
  load: 'loading' | 'error' | 'ok';
  loadError: string;
  rows: Row[];
  count: string;
  undo: number;
  saving: boolean;
  message: string;
}

const UNDO_LIMIT = 5;

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export class TaskModel {
  private load: View['load'] = 'loading';
  private loadError = '';
  /** every task seen in a list read, with its last values from the server */
  private known = new Map<number, { title: string; done: boolean }>();
  /** the ids in the latest applied list read */
  private serverIds = new Set<number>();
  private appliedSeq = 0;
  private askedSeq = 0;
  private seq = 0;
  private journal: Entry[] = [];
  /** the changes undo can take back, oldest first */
  private stack: number[] = [];
  private message = '';
  private listeners: Array<() => void> = [];

  subscribe(listener: () => void): void {
    this.listeners.push(listener);
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }

  start(): void {
    this.ask();
  }

  retry(): void {
    this.load = 'loading';
    this.loadError = '';
    this.ask();
    this.notify();
  }

  view(): View {
    const rows: Row[] = [...this.known.keys()]
      .filter((id) => this.value(id, 'deleted') === false)
      .sort((a, b) => a - b)
      .map((id) => ({ id, title: String(this.value(id, 'title')), done: this.value(id, 'done') === true }));
    const done = rows.filter((row) => row.done).length;
    return {
      load: this.load,
      loadError: this.loadError,
      rows,
      count: `${done} of ${rows.length} done`,
      undo: this.stack.length,
      saving: this.journal.some((entry) => entry.status === 'pending'),
      message: this.message,
    };
  }

  titleOf(id: number): string {
    return String(this.value(id, 'title'));
  }

  rename(id: number, typed: string): void {
    const title = typed.trim();
    if (title === '' || title === this.titleOf(id)) return;
    this.change(id, 'rename', 'title', title, null);
  }

  toggle(id: number): void {
    this.change(id, 'done', 'done', this.value(id, 'done') !== true, null);
  }

  remove(id: number): void {
    this.change(id, 'delete', 'deleted', true, null);
  }

  undo(): void {
    const seq = this.stack.pop();
    if (seq === undefined) return;
    const target = this.journal.find((entry) => entry.seq === seq);
    if (!target) return;
    if (target.action === 'rename') {
      this.change(target.id, 'rename', 'title', String(this.before(target, 'title')), seq);
    } else if (target.action === 'done') {
      this.change(target.id, 'done', 'done', this.before(target, 'done') === true, seq);
    } else if (target.action === 'delete') {
      this.change(target.id, 'restore', 'deleted', false, seq);
    }
  }

  /** what the page shows for one field of a task: the latest change not declined, else the server's value */
  private value(id: number, field: Field): Value {
    for (let i = this.journal.length - 1; i >= 0; i--) {
      const entry = this.journal[i];
      if (entry.id === id && entry.field === field && entry.status !== 'declined') {
        return entry.status === 'confirmed' ? this.server(id, field) : entry.value;
      }
    }
    return this.server(id, field);
  }

  /** the value of a field just before the given change, with the changes not declined */
  private before(entry: Entry, field: Field): Value {
    for (let i = this.journal.length - 1; i >= 0; i--) {
      const other = this.journal[i];
      if (other.seq < entry.seq && other.id === entry.id && other.field === field && other.status !== 'declined') {
        return other.value;
      }
    }
    return entry.snapshot[field];
  }

  private server(id: number, field: Field): Value {
    if (field === 'deleted') return !this.serverIds.has(id);
    const known = this.known.get(id);
    if (field === 'title') return known?.title ?? '';
    return known?.done ?? false;
  }

  private snapshot(id: number): Snapshot {
    return {
      title: String(this.server(id, 'title')),
      done: this.server(id, 'done') === true,
      deleted: this.server(id, 'deleted') === true,
    };
  }

  private change(id: number, action: Action, field: Field, value: Value, undoOf: number | null): void {
    const entry: Entry = {
      seq: ++this.seq,
      id,
      action,
      field,
      value,
      status: 'pending',
      confirmBy: 0,
      undoOf,
      snapshot: this.snapshot(id),
      titleBefore: '',
    };
    entry.titleBefore = String(this.before(entry, 'title'));
    this.journal.push(entry);
    if (undoOf === null) {
      this.stack.push(entry.seq);
      this.trim();
    }
    this.message = '';
    this.notify();
    this.request(entry).then(
      () => this.accepted(entry),
      (error: unknown) => this.declined(entry, errorText(error)),
    );
  }

  private request(entry: Entry): Promise<unknown> {
    switch (entry.action) {
      case 'rename':
        return renameTask(entry.id, String(entry.value));
      case 'done':
        return setDone(entry.id, entry.value === true);
      case 'delete':
        return deleteTask(entry.id);
      case 'restore':
        return restoreTask(entry.id);
    }
  }

  private accepted(entry: Entry): void {
    if (entry.status !== 'pending') return;
    entry.status = 'accepted';
    entry.confirmBy = this.ask();
    this.notify();
  }

  private declined(entry: Entry, message: string): void {
    if (entry.status === 'declined') return;
    entry.status = 'declined';
    if (entry.undoOf === null) {
      this.stack = this.stack.filter((seq) => seq !== entry.seq);
    } else {
      const target = this.journal.find((other) => other.seq === entry.undoOf);
      if (target && target.status !== 'declined' && !this.stack.includes(target.seq)) {
        this.stack.push(target.seq);
        this.stack.sort((a, b) => a - b);
        this.trim();
      }
    }
    const title = entry.titleBefore;
    switch (entry.action) {
      case 'rename':
        this.message = `could not rename "${title}": ${message}`;
        break;
      case 'done':
        this.message = `could not mark "${title}" ${entry.value === true ? 'done' : 'not done'}: ${message}`;
        break;
      case 'delete':
        this.message = `could not delete "${title}": ${message}`;
        break;
      case 'restore':
        this.message = `could not restore "${title}": ${message}`;
        break;
    }
    this.notify();
  }

  private trim(): void {
    while (this.stack.length > UNDO_LIMIT) this.stack.shift();
  }

  /** asks for the list; returns its number */
  private ask(): number {
    const seq = ++this.askedSeq;
    fetchTasks().then(
      (list) => this.applyList(seq, list),
      (error: unknown) => this.failList(seq, errorText(error)),
    );
    return seq;
  }

  private applyList(seq: number, list: Task[]): void {
    if (seq <= this.appliedSeq) return;
    this.appliedSeq = seq;
    this.serverIds = new Set(list.map((task) => task.id));
    for (const task of list) this.known.set(task.id, { title: task.title, done: task.done });
    for (const entry of this.journal) {
      if (entry.status === 'accepted' && entry.confirmBy <= seq) entry.status = 'confirmed';
    }
    this.load = 'ok';
    this.loadError = '';
    this.notify();
  }

  private failList(seq: number, message: string): void {
    if (seq <= this.appliedSeq || seq < this.askedSeq) return;
    if (this.load === 'ok') {
      this.message = `could not reload: ${message}`;
    } else {
      this.load = 'error';
      this.loadError = message;
    }
    this.notify();
  }
}
