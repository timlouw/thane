import { deleteTask, fetchTasks, renameTask, restoreTask, setDone } from './api.js';
import type { Task } from './api.js';

type Kind = 'rename' | 'done' | 'delete' | 'restore';

interface Change {
  seq: number;
  kind: Kind;
  id: number;
  title: string; // value for rename
  done: boolean; // value for done
  snapshot: Task; // the task as shown before this change
  name: string; // title shown before this change
  undoOf: number | null;
  status: 'air' | 'accepted' | 'declined';
  reqId: number;
}

export interface Snapshot {
  tasks: Task[];
  loading: boolean;
  loadError: string | null;
  message: string;
  saving: boolean;
  undoCount: number;
  doneCount: number;
}

const LIMIT = 5;

export class Store {
  private server: Task[] | null = null;
  private loading = true;
  private loadError: string | null = null;
  private message = '';
  private saving = 0;
  private changes: Change[] = [];
  private seq = 0;
  private fetchSeq = 0;
  private applied = 0;
  private started = false;
  private listeners = new Set<() => void>();
  private snap: Snapshot;

  constructor() {
    this.snap = this.build();
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  getSnapshot = (): Snapshot => this.snap;

  private emit() {
    this.snap = this.build();
    this.listeners.forEach((l) => l());
  }

  private live(c: Change): boolean {
    if (c.status === 'declined') return false;
    if (c.status === 'accepted' && this.applied >= c.reqId) return false;
    return true;
  }

  private display(): Task[] {
    const map = new Map<number, Task>();
    for (const t of this.server ?? []) map.set(t.id, t);
    for (const c of this.changes) {
      if (!this.live(c)) continue;
      const cur = map.get(c.id);
      if (c.kind === 'delete') map.delete(c.id);
      else if (c.kind === 'restore') {
        if (!cur) map.set(c.id, c.snapshot);
      } else if (cur) {
        map.set(c.id, c.kind === 'rename' ? { ...cur, title: c.title } : { ...cur, done: c.done });
      }
    }
    return [...map.values()].sort((a, b) => a.id - b.id);
  }

  private stack(): number[] {
    let st: number[] = [];
    for (const c of this.changes) {
      if (c.status === 'declined') continue;
      if (c.undoOf !== null) {
        st = st.filter((s) => s !== c.undoOf);
      } else {
        st.push(c.seq);
        if (st.length > LIMIT) st.shift();
      }
    }
    return st;
  }

  private build(): Snapshot {
    const tasks = this.display();
    return {
      tasks,
      loading: this.loading,
      loadError: this.loadError,
      message: this.message,
      saving: this.saving > 0,
      undoCount: this.stack().length,
      doneCount: tasks.filter((t) => t.done).length,
    };
  }

  start() {
    if (this.started) return;
    this.started = true;
    this.read(true);
  }

  retry() {
    this.loading = true;
    this.loadError = null;
    this.read(true);
    this.emit();
  }

  private read(initial: boolean) {
    const id = ++this.fetchSeq;
    fetchTasks().then(
      (list) => {
        if (id > this.applied) {
          this.server = list;
          this.applied = id;
        }
        if (initial) {
          this.loading = false;
          this.loadError = null;
        }
        this.emit();
      },
      (e: unknown) => {
        const m = e instanceof Error ? e.message : String(e);
        if (initial) {
          this.loading = false;
          this.loadError = m;
        } else {
          this.message = `could not reload: ${m}`;
        }
        this.emit();
      },
    );
  }

  private submit(c: Change) {
    this.changes.push(c);
    this.message = '';
    this.saving++;
    const call: Promise<unknown> =
      c.kind === 'rename'
        ? renameTask(c.id, c.title)
        : c.kind === 'done'
          ? setDone(c.id, c.done)
          : c.kind === 'delete'
            ? deleteTask(c.id)
            : restoreTask(c.id);
    call.then(
      () => {
        this.saving--;
        c.status = 'accepted';
        c.reqId = this.fetchSeq + 1;
        this.read(false);
        this.emit();
      },
      (e: unknown) => {
        const m = e instanceof Error ? e.message : String(e);
        this.saving--;
        c.status = 'declined';
        const q = `"${c.name}"`;
        this.message =
          c.kind === 'rename'
            ? `could not rename ${q}: ${m}`
            : c.kind === 'done'
              ? `could not mark ${q} ${c.done ? 'done' : 'not done'}: ${m}`
              : c.kind === 'delete'
                ? `could not delete ${q}: ${m}`
                : `could not restore ${q}: ${m}`;
        this.emit();
      },
    );
    this.emit();
  }

  private make(kind: Kind, task: Task, undoOf: number | null, title: string, done: boolean, name: string): Change {
    return { seq: ++this.seq, kind, id: task.id, title, done, snapshot: task, name, undoOf, status: 'air', reqId: 0 };
  }

  private find(id: number): Task | undefined {
    return this.display().find((t) => t.id === id);
  }

  toggle(id: number) {
    const t = this.find(id);
    if (!t) return;
    this.submit(this.make('done', t, null, t.title, !t.done, t.title));
  }

  remove(id: number) {
    const t = this.find(id);
    if (!t) return;
    this.submit(this.make('delete', t, null, t.title, t.done, t.title));
  }

  rename(id: number, raw: string) {
    const t = this.find(id);
    const title = raw.trim();
    if (!t || title === '' || title === t.title) return;
    this.submit(this.make('rename', t, null, title, t.done, t.title));
  }

  undo() {
    const st = this.stack();
    const top = st[st.length - 1];
    if (top === undefined) return;
    const target = this.changes.find((c) => c.seq === top);
    if (!target) return;
    const s = target.snapshot;
    const cur = this.find(s.id);
    const name = cur ? cur.title : s.title;
    if (target.kind === 'rename') this.submit(this.make('rename', s, top, s.title, s.done, name));
    else if (target.kind === 'done') this.submit(this.make('done', s, top, s.title, s.done, name));
    else this.submit(this.make('restore', s, top, s.title, s.done, name));
  }
}
