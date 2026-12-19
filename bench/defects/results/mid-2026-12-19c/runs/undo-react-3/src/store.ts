import { fetchTasks, renameTask, setDone, deleteTask, restoreTask } from './api.js';
import type { Task } from './api.js';

export type Kind = 'rename' | 'done' | 'delete' | 'restore';
export type Entry = { seq: number; id: number; kind: 'rename' | 'done' | 'delete'; before: string | boolean; title: string };
export type Op = {
  seq: number;
  id: number;
  kind: Kind;
  value: string | boolean;
  status: 'air' | 'acked';
  title: string;
  undoes?: Entry;
};
export type State = {
  phase: 'loading' | 'error' | 'ready';
  error: string;
  server: Task[];
  known: Record<number, Task>;
  ops: Op[];
  stack: Entry[];
  message: string;
  saving: number;
};

type Shown = Task & { deleted: boolean };

function apply(t: Shown, op: Op): Shown {
  if (op.kind === 'rename') return { ...t, title: op.value as string };
  if (op.kind === 'done') return { ...t, done: op.value as boolean };
  if (op.kind === 'delete') return { ...t, deleted: true };
  return { ...t, deleted: false };
}

function resolve(s: Pick<State, 'server' | 'known' | 'ops'>): Shown[] {
  const ids = new Set<number>(s.server.map((t) => t.id));
  for (const op of s.ops) ids.add(op.id);
  const out: Shown[] = [];
  for (const id of [...ids].sort((a, b) => a - b)) {
    const base = s.server.find((t) => t.id === id) ?? s.known[id];
    if (!base) continue;
    let t: Shown = { ...base, deleted: false };
    for (const op of s.ops) if (op.id === id) t = apply(t, op);
    out.push(t);
  }
  return out;
}

export function visibleTasks(s: State): Task[] {
  return resolve(s)
    .filter((t) => !t.deleted)
    .map(({ id, title, done }) => ({ id, title, done }));
}

export class Store {
  private state: State = {
    phase: 'loading',
    error: '',
    server: [],
    known: {},
    ops: [],
    stack: [],
    message: '',
    saving: 0,
  };
  private listeners = new Set<() => void>();
  private seq = 0;
  private fetchSeq = 0;
  private applied = 0;
  private declined = new Set<number>();
  private started = false;

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };
  getSnapshot = () => this.state;

  private set(p: Partial<State>) {
    this.state = { ...this.state, ...p };
    for (const l of this.listeners) l();
  }

  start() {
    if (this.started) return;
    this.started = true;
    this.load();
  }

  retry() {
    this.set({ phase: 'loading', error: '' });
    this.load();
  }

  private load() {
    const r = ++this.fetchSeq;
    fetchTasks().then(
      (list) => {
        if (r < this.applied) return;
        this.applied = r;
        this.set({ phase: 'ready', error: '', ...this.merge(list, new Set()) });
      },
      (e: unknown) => {
        if (this.state.phase === 'loading') this.set({ phase: 'error', error: msg(e) });
      },
    );
  }

  private merge(list: Task[], covered: Set<number>) {
    const known = { ...this.state.known };
    const ids = new Set(list.map((t) => t.id));
    for (const t of resolve(this.state)) {
      if (!ids.has(t.id)) known[t.id] = { id: t.id, title: t.title, done: t.done };
    }
    for (const t of list) known[t.id] = t;
    return { server: list, known, ops: this.state.ops.filter((o) => !covered.has(o.seq)) };
  }

  private reload() {
    const r = ++this.fetchSeq;
    const covered = new Set(this.state.ops.filter((o) => o.status === 'acked').map((o) => o.seq));
    fetchTasks().then(
      (list) => {
        if (r < this.applied) return;
        this.applied = r;
        this.set(this.merge(list, covered));
      },
      (e: unknown) => {
        if (r > this.applied) this.set({ message: `could not reload: ${msg(e)}` });
      },
    );
  }

  private shown(id: number) {
    return resolve(this.state).find((t) => t.id === id);
  }

  private send(op: Op) {
    this.set({ ops: [...this.state.ops, op], saving: this.state.saving + 1 });
    let p: Promise<unknown>;
    if (op.kind === 'rename') p = renameTask(op.id, op.value as string);
    else if (op.kind === 'done') p = setDone(op.id, op.value as boolean);
    else if (op.kind === 'delete') p = deleteTask(op.id);
    else p = restoreTask(op.id);
    p.then(
      () => {
        this.set({
          saving: this.state.saving - 1,
          ops: this.state.ops.map((o) => (o.seq === op.seq ? { ...o, status: 'acked' as const } : o)),
        });
        this.reload();
      },
      (e: unknown) => this.decline(op, msg(e)),
    );
  }

  private decline(op: Op, m: string) {
    let stack = this.state.stack.filter((e) => e.seq !== op.seq);
    this.declined.add(op.seq);
    const u = op.undoes;
    if (u && !this.declined.has(u.seq)) {
      stack = [...stack, u].sort((a, b) => a.seq - b.seq).slice(-5);
    }
    let what: string;
    if (op.kind === 'rename') what = 'rename';
    else if (op.kind === 'done') what = op.value ? 'mark done' : 'mark not done';
    else if (op.kind === 'delete') what = 'delete';
    else what = 'restore';
    const text =
      op.kind === 'done'
        ? `could not mark "${op.title}" ${op.value ? 'done' : 'not done'}: ${m}`
        : `could not ${what} "${op.title}": ${m}`;
    this.set({
      saving: this.state.saving - 1,
      ops: this.state.ops.filter((o) => o.seq !== op.seq),
      stack,
      message: text,
    });
  }

  private change(entry: Omit<Entry, 'seq'>, value: string | boolean, kind: Kind) {
    const seq = ++this.seq;
    const e: Entry = { ...entry, seq };
    this.set({ message: '', stack: [...this.state.stack, e].slice(-5) });
    this.send({ seq, id: entry.id, kind, value, status: 'air', title: entry.title });
  }

  toggle(id: number) {
    const t = this.shown(id);
    if (!t || t.deleted) return;
    this.change({ id, kind: 'done', before: t.done, title: t.title }, !t.done, 'done');
  }

  remove(id: number) {
    const t = this.shown(id);
    if (!t || t.deleted) return;
    this.change({ id, kind: 'delete', before: t.title, title: t.title }, true, 'delete');
  }

  rename(id: number, raw: string) {
    const title = raw.trim();
    const t = this.shown(id);
    if (!t || t.deleted || title === '' || title === t.title) return;
    this.change({ id, kind: 'rename', before: t.title, title: t.title }, title, 'rename');
  }

  undo() {
    const entry = this.state.stack[this.state.stack.length - 1];
    if (!entry) return;
    const seq = ++this.seq;
    const t = this.shown(entry.id);
    const title = t && !t.deleted ? t.title : entry.title;
    this.set({ message: '', stack: this.state.stack.slice(0, -1) });
    const kind: Kind = entry.kind === 'delete' ? 'restore' : entry.kind;
    const value = entry.kind === 'delete' ? false : entry.before;
    this.send({ seq, id: entry.id, kind, value, status: 'air', title, undoes: entry });
  }
}

function msg(e: unknown) {
  return e instanceof Error ? e.message : String(e);
}
