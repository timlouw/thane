import { deleteTask, fetchTasks, renameTask, restoreTask, setDone } from './api.js';
import type { Task } from './api.js';

/** What a change does to the list; an undo is a change of its own */
export type Op =
  | { type: 'rename'; id: number; title: string }
  | { type: 'done'; id: number; done: boolean }
  | { type: 'delete'; id: number }
  | { type: 'restore'; task: Task };

/** One click the user made: a change, or an undo of a change */
interface Entry {
  seq: number;
  op: Op;
  /** for a change: the op that takes it back; null for an undo */
  inverse: Op | null;
  /** for an undo: the seq of the change it takes back; null for a change */
  undoes: number | null;
  /** the title the message names the task by */
  name: string;
  status: 'pending' | 'accepted' | 'declined';
  /** the order in which the save was accepted; 0 until then */
  acceptedAt: number;
}

export interface View {
  load: 'loading' | 'ready' | 'error';
  loadError: string;
  rows: Task[];
  undoCount: number;
  saving: boolean;
  message: string;
  editing: { id: number; draft: string } | null;
}

const UNDO_LIMIT = 5;

function reason(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function opId(op: Op): number {
  return op.type === 'restore' ? op.task.id : op.id;
}

/** applies one op to a list, returning a new list */
function apply(list: Task[], op: Op): Task[] {
  switch (op.type) {
    case 'rename':
      return list.map((t) => (t.id === op.id ? { ...t, title: op.title } : t));
    case 'done':
      return list.map((t) => (t.id === op.id ? { ...t, done: op.done } : t));
    case 'delete':
      return list.filter((t) => t.id !== op.id);
    case 'restore':
      return list.some((t) => t.id === op.task.id)
        ? list
        : [...list, { ...op.task }].sort((a, b) => a.id - b.id);
  }
}

function request(op: Op): Promise<unknown> {
  switch (op.type) {
    case 'rename':
      return renameTask(op.id, op.title);
    case 'done':
      return setDone(op.id, op.done);
    case 'delete':
      return deleteTask(op.id);
    case 'restore':
      return restoreTask(op.task.id);
  }
}

function failure(op: Op, name: string, why: string): string {
  switch (op.type) {
    case 'rename':
      return `could not rename "${name}": ${why}`;
    case 'done':
      return `could not mark "${name}" ${op.done ? 'done' : 'not done'}: ${why}`;
    case 'delete':
      return `could not delete "${name}": ${why}`;
    case 'restore':
      return `could not restore "${name}": ${why}`;
  }
}

/**
 * The page's state. The list is the last read from the server plus every entry that is not declined, applied in
 * order. A declined entry is left out, so the list and the undo stack are what they would be had it never been
 * made. An entry stays applied until a read that was asked after its save was accepted has come back.
 */
export class TaskStore {
  private version = 0;
  private listeners = new Set<() => void>();
  private started = false;
  private load: View['load'] = 'loading';
  private loadError = '';
  private base: Task[] = [];
  private baseSeq = 0;
  private baseStamp = 0;
  private issued = 0;
  private acceptCount = 0;
  private nextSeq = 1;
  private entries: Entry[] = [];
  private editor: { id: number; draft: string } | null = null;
  private msg = '';

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getVersion = (): number => this.version;

  private changed(): void {
    this.version += 1;
    for (const listener of this.listeners) listener();
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.fetchList(true);
  }

  retry(): void {
    this.load = 'loading';
    this.loadError = '';
    this.fetchList(true);
    this.changed();
  }

  toggle(id: number): void {
    const shown = this.visible().find((t) => t.id === id);
    if (!shown) return;
    this.record(
      { type: 'done', id, done: !shown.done },
      { type: 'done', id, done: shown.done },
      null,
      shown.title,
    );
  }

  rename(id: number, title: string): void {
    const shown = this.visible().find((t) => t.id === id);
    if (!shown) return;
    this.record(
      { type: 'rename', id, title },
      { type: 'rename', id, title: shown.title },
      null,
      shown.title,
    );
  }

  remove(id: number): void {
    const shown = this.visible().find((t) => t.id === id);
    if (!shown) return;
    if (this.editor && this.editor.id === id) this.editor = null;
    this.record({ type: 'delete', id }, { type: 'restore', task: { ...shown } }, null, shown.title);
  }

  undo(): void {
    const stack = this.stack();
    const seq = stack[stack.length - 1];
    if (seq === undefined) return;
    const target = this.entries.find((e) => e.seq === seq);
    const inverse = target?.inverse;
    if (!target || !inverse) return;
    const shown = this.visible().find((t) => t.id === opId(inverse));
    this.record(inverse, null, seq, shown ? shown.title : target.name);
  }

  beginEdit(id: number): void {
    const shown = this.visible().find((t) => t.id === id);
    if (!shown) return;
    this.editor = { id, draft: shown.title };
    this.changed();
  }

  setDraft(draft: string): void {
    if (!this.editor) return;
    this.editor = { ...this.editor, draft };
    this.changed();
  }

  cancelEdit(): void {
    this.editor = null;
    this.changed();
  }

  commitEdit(): void {
    const editor = this.editor;
    if (!editor) return;
    this.editor = null;
    const title = editor.draft.trim();
    const shown = this.visible().find((t) => t.id === editor.id);
    if (shown && title !== '' && title !== shown.title) {
      this.rename(shown.id, title);
    } else {
      this.changed();
    }
  }

  view(): View {
    return {
      load: this.load,
      loadError: this.loadError,
      rows: this.visible(),
      undoCount: this.stack().length,
      saving: this.entries.some((e) => e.status === 'pending'),
      message: this.msg,
      editing: this.editor,
    };
  }

  private visible(): Task[] {
    if (this.load !== 'ready') return [];
    let list = this.base;
    for (const e of this.entries) {
      if (e.status === 'declined') continue;
      if (e.status === 'accepted' && e.acceptedAt <= this.baseStamp) continue;
      list = apply(list, e.op);
    }
    return list;
  }

  /** the seqs of the changes Undo can take back, oldest first */
  private stack(): number[] {
    const stack: number[] = [];
    for (const e of this.entries) {
      if (e.status === 'declined') continue;
      if (e.undoes !== null) {
        const at = stack.indexOf(e.undoes);
        if (at >= 0) stack.splice(at, 1);
      } else {
        stack.push(e.seq);
        if (stack.length > UNDO_LIMIT) stack.shift();
      }
    }
    return stack;
  }

  private record(op: Op, inverse: Op | null, undoes: number | null, name: string): void {
    const entry: Entry = {
      seq: this.nextSeq,
      op,
      inverse,
      undoes,
      name,
      status: 'pending',
      acceptedAt: 0,
    };
    this.nextSeq += 1;
    this.entries.push(entry);
    this.msg = '';
    this.changed();
    this.save(entry);
  }

  private save(entry: Entry): void {
    request(entry.op).then(
      () => {
        entry.status = 'accepted';
        this.acceptCount += 1;
        entry.acceptedAt = this.acceptCount;
        this.changed();
        this.fetchList(false);
      },
      (err: unknown) => {
        entry.status = 'declined';
        this.msg = failure(entry.op, entry.name, reason(err));
        this.changed();
      },
    );
  }

  private fetchList(initial: boolean): void {
    this.issued += 1;
    const seq = this.issued;
    const stamp = this.acceptCount;
    fetchTasks().then(
      (list) => {
        if (seq < this.baseSeq) return;
        this.base = list;
        this.baseSeq = seq;
        this.baseStamp = stamp;
        this.load = 'ready';
        this.loadError = '';
        this.changed();
      },
      (err: unknown) => {
        if (seq < this.baseSeq) return;
        if (initial) {
          this.load = 'error';
          this.loadError = reason(err);
        } else {
          this.msg = `could not reload: ${reason(err)}`;
        }
        this.changed();
      },
    );
  }
}
