import { fetchTasks, renameTask, setDone, deleteTask, restoreTask } from './api.js';
import type { Task } from './api.js';

export type Kind = 'rename' | 'done' | 'delete' | 'restore';

export type Op = {
  key: number;
  kind: Kind;
  id: number;
  title: string; // title shown before this op, for messages
  text: string;
  flag: boolean;
  row: Task | null;
  status: 'air' | 'accepted';
  cover: number;
};

export type Entry = {
  key: number;
  undo: boolean;
  target: number;
  declined: boolean;
  kind: Kind;
  id: number;
  before: Task | null; // the row as shown before the change
};

export type State = {
  phase: 'loading' | 'error' | 'ready';
  error: string;
  base: Task[];
  ops: Op[];
  log: Entry[];
  message: string;
  applied: number;
};

export function apply(base: Task[], ops: Op[], skip = -1): Task[] {
  let rows = base.map((r) => ({ ...r }));
  for (const op of ops) {
    if (op.key === skip) continue;
    if (op.kind === 'rename') {
      rows = rows.map((r) => (r.id === op.id ? { ...r, title: op.text } : r));
    } else if (op.kind === 'done') {
      rows = rows.map((r) => (r.id === op.id ? { ...r, done: op.flag } : r));
    } else if (op.kind === 'delete') {
      rows = rows.filter((r) => r.id !== op.id);
    } else if (op.row && !rows.some((r) => r.id === op.id)) {
      rows = [...rows, { ...op.row }].sort((a, b) => a.id - b.id);
    }
  }
  return rows;
}

export function undoStack(log: Entry[]): number[] {
  let stack: number[] = [];
  for (const e of log) {
    if (e.declined) continue;
    if (e.undo) {
      stack = stack.filter((k) => k !== e.target);
    } else {
      stack.push(e.key);
      if (stack.length > 5) stack.shift();
    }
  }
  return stack;
}

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export class Store {
  state: State = { phase: 'loading', error: '', base: [], ops: [], log: [], message: '', applied: 0 };
  private listeners = new Set<() => void>();
  private seq = 0;
  private nextKey = 0;
  private started = false;

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };
  getState = () => this.state;
  private set(patch: Partial<State>) {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }

  start = () => {
    if (this.started) return;
    this.started = true;
    this.load();
  };

  load = () => {
    this.set({ phase: 'loading', error: '' });
    const seq = ++this.seq;
    fetchTasks().then(
      (rows) => this.receive(seq, rows),
      (e) => {
        if (this.state.phase === 'loading') this.set({ phase: 'error', error: msg(e) });
      },
    );
  };

  private receive(seq: number, rows: Task[]) {
    if (seq < this.state.applied) return;
    this.set({
      phase: 'ready',
      base: rows,
      applied: seq,
      ops: this.state.ops.filter((o) => !(o.status === 'accepted' && o.cover <= seq)),
    });
  }

  private shown(skip = -1) {
    return apply(this.state.base, this.state.ops, skip);
  }

  private submit(
    kind: Kind,
    id: number,
    title: string,
    text: string,
    flag: boolean,
    row: Task | null,
    undo: boolean,
    target: number,
    before: Task | null,
  ) {
    const key = ++this.nextKey;
    const op: Op = { key, kind, id, title, text, flag, row, status: 'air', cover: 0 };
    const entry: Entry = { key, undo, target, declined: false, kind, id, before };
    this.set({ ops: [...this.state.ops, op], log: [...this.state.log, entry], message: '' });
    let p: Promise<unknown>;
    if (kind === 'rename') p = renameTask(id, text);
    else if (kind === 'done') p = setDone(id, flag);
    else if (kind === 'delete') p = deleteTask(id);
    else p = restoreTask(id);
    p.then(
      () => {
        const cover = ++this.seq;
        this.set({
          ops: this.state.ops.map((o) => (o.key === key ? { ...o, status: 'accepted', cover } : o)),
        });
        fetchTasks().then(
          (rows) => this.receive(cover, rows),
          (e) => this.set({ message: `could not reload: ${msg(e)}` }),
        );
      },
      (e) => {
        const what =
          kind === 'rename'
            ? `rename "${title}"`
            : kind === 'done'
              ? `mark "${title}" ${flag ? 'done' : 'not done'}`
              : kind === 'delete'
                ? `delete "${title}"`
                : `restore "${title}"`;
        this.set({
          ops: this.state.ops.filter((o) => o.key !== key),
          log: this.state.log.map((l) => (l.key === key ? { ...l, declined: true } : l)),
          message: `could not ${what}: ${msg(e)}`,
        });
      },
    );
  }

  private row(id: number) {
    return this.shown().find((r) => r.id === id) ?? null;
  }

  toggle = (id: number) => {
    const r = this.row(id);
    if (!r) return;
    this.submit('done', id, r.title, '', !r.done, null, false, 0, r);
  };
  rename = (id: number, text: string) => {
    const r = this.row(id);
    if (!r) return;
    this.submit('rename', id, r.title, text, false, null, false, 0, r);
  };
  remove = (id: number) => {
    const r = this.row(id);
    if (!r) return;
    this.submit('delete', id, r.title, '', false, null, false, 0, r);
  };
  undo = () => {
    const stack = undoStack(this.state.log);
    const key = stack[stack.length - 1];
    if (key === undefined) return;
    const e = this.state.log.find((l) => l.key === key);
    if (!e) return;
    const live = this.state.ops.some((o) => o.key === key);
    const before = (live ? this.shown(key).find((r) => r.id === e.id) : null) ?? e.before;
    if (!before) return;
    const now = this.row(e.id);
    const title = now ? now.title : before.title;
    if (e.kind === 'rename') this.submit('rename', e.id, title, before.title, false, null, true, key, before);
    else if (e.kind === 'done') this.submit('done', e.id, title, '', before.done, null, true, key, before);
    else this.submit('restore', e.id, before.title, '', false, before, true, key, before);
  };
}
