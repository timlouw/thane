import { action, batch, computed, effect, signal, untrack } from 'thane';
import { deleteTask, fetchTasks, renameTask, restoreTask, setDone } from '../api.js';

export type Task = { id: number; title: string; done: boolean };
type Kind = 'rename' | 'done' | 'delete' | 'restore';
type Op = {
  n: number;
  kind: Kind;
  id: number;
  title: string;
  done: boolean;
  origin: Task;
  undoOf: number | null;
  status: 'air' | 'accepted' | 'declined';
  acceptedTick: number;
  settled: boolean;
};

const KEEP = 5;
let epoch = 0;
let tick = 0;
let opCount = 0;

export const tasksRead = computed(async () => fetchTasks());
const server = computed(() => tasksRead() ?? []);
export const message = signal('');
export const drafts = signal<Record<number, string>>({});
const ops = signal<Op[]>([]);

export const shown = computed(() => {
  const live = ops().filter((o) => o.status !== 'declined' && !o.settled);
  const rows = new Map<number, Task>();
  for (const t of server()) rows.set(t.id, { ...t });
  for (const o of live) {
    if (o.kind === 'restore' && !rows.has(o.id)) rows.set(o.id, { id: o.id, title: o.title, done: o.done });
  }
  const gone = new Set<number>();
  for (const o of live) {
    const row = rows.get(o.id);
    if (!row) continue;
    if (o.kind === 'rename') row.title = o.title;
    else if (o.kind === 'done') row.done = o.done;
    else if (o.kind === 'delete') gone.add(o.id);
    else gone.delete(o.id);
  }
  return [...rows.values()].filter((t) => !gone.has(t.id)).sort((a, b) => a.id - b.id);
});
export const doneCount = computed(() => shown().filter((t) => t.done).length);
export const saving = computed(() => ops().some((o) => o.status === 'air'));
export const stack = computed(() => {
  let s: number[] = [];
  for (const o of ops()) {
    if (o.status === 'declined') continue;
    if (o.undoOf === null) {
      s.push(o.n);
      if (s.length > KEEP) s.shift();
    } else {
      const target = o.undoOf;
      s = s.filter((n) => n !== target);
    }
  }
  return s;
});

function patch(n: number, changes: Partial<Op>) {
  ops(ops().map((o) => (o.n === n ? { ...o, ...changes } : o)));
}

function text(o: Op): string {
  const name = `"${o.origin.title}"`;
  if (o.kind === 'rename') return `could not rename ${name}`;
  if (o.kind === 'done') return `could not mark ${name} ${o.done ? 'done' : 'not done'}`;
  if (o.kind === 'delete') return `could not delete ${name}`;
  return `could not restore ${name}`;
}

function accepted(e: number, n: number) {
  if (e !== epoch) return;
  patch(n, { status: 'accepted', acceptedTick: ++tick });
  tasksRead.reload();
}
function declined(e: number, n: number, error: unknown) {
  if (e !== epoch) return;
  const o = ops().find((x) => x.n === n);
  patch(n, { status: 'declined' });
  message(`${o ? text(o) : 'could not save'}: ${error instanceof Error ? error.message : String(error)}`);
}

const send = action(async (o: Op) => {
  const e = epoch;
  try {
    if (o.kind === 'rename') await renameTask(o.id, o.title);
    else if (o.kind === 'done') await setDone(o.id, o.done);
    else if (o.kind === 'delete') await deleteTask(o.id);
    else await restoreTask(o.id);
  } catch (error) {
    declined(e, o.n, error);
    return;
  }
  accepted(e, o.n);
});

effect(() => {
  const list = tasksRead();
  if (list === undefined) return;
  untrack(() => {
    if (ops().some((o) => o.status === 'accepted' && !o.settled)) {
      ops(ops().map((o) => (o.status === 'accepted' && !o.settled ? { ...o, settled: true } : o)));
    }
  });
});
effect(() => {
  const error = tasksRead.error();
  if (error && untrack(tasksRead) !== undefined) message(`could not reload: ${error.message}`);
});

export function init() {
  epoch++;
  tick = 0;
  opCount = 0;
  batch(() => {
    message('');
    drafts({});
    ops([]);
  });

}
export function retry() {
  tasksRead.reload();
}

function add(kind: Kind, id: number, title: string, done: boolean, origin: Task, undoOf: number | null) {
  const o: Op = { n: ++opCount, kind, id, title, done, origin, undoOf, status: 'air', acceptedTick: 0, settled: false };
  batch(() => {
    message('');
    ops([...ops(), o]);
  });
  send(o);
}

function find(id: number): Task | undefined {
  return shown().find((t) => t.id === id);
}

export function toggle(id: number) {
  const row = find(id);
  if (row) add('done', id, row.title, !row.done, row, null);
}
export function remove(id: number) {
  const row = find(id);
  if (row) add('delete', id, row.title, row.done, row, null);
}
export function rename(id: number, title: string) {
  const row = find(id);
  if (row && title !== '' && title !== row.title) add('rename', id, title, row.done, row, null);
}

function before(list: Op[], id: number, kind: Kind, idx: number, fallback: Task): Task {
  const same = (o: Op) => o.id === id && o.kind === kind;
  const earlier = list.slice(0, idx).filter((o) => same(o) && o.status !== 'declined');
  const last = earlier[earlier.length - 1];
  if (last) return { id, title: last.title, done: last.done };
  const first = list.find(same);
  return first && first.n !== list[idx]?.n ? first.origin : (list[idx]?.origin ?? fallback);
}

export function undo() {
  const n = stack()[stack().length - 1];
  if (n === undefined) return;
  const list = ops();
  const idx = list.findIndex((o) => o.n === n);
  const target = list[idx];
  if (!target) return;
  const current = find(target.id) ?? target.origin;
  if (target.kind === 'rename') {
    const value = before(list, target.id, 'rename', idx, target.origin);
    add('rename', target.id, value.title, current.done, current, n);
  } else if (target.kind === 'done') {
    const value = before(list, target.id, 'done', idx, target.origin);
    add('done', target.id, current.title, value.done, current, n);
  } else {
    const t = before(list, target.id, 'rename', idx, target.origin);
    const d = before(list, target.id, 'done', idx, target.origin);
    const snap = { id: target.id, title: t.title, done: d.done };
    add('restore', target.id, snap.title, snap.done, snap, n);
  }
}

export function openEditor(id: number) {
  const row = find(id);
  if (row) drafts({ ...drafts(), [id]: row.title });
}
export function setDraft(id: number, value: string) {
  drafts({ ...drafts(), [id]: value });
}
export function closeEditor(id: number) {
  const next = { ...drafts() };
  delete next[id];
  drafts(next);
}
export function saveEditor(id: number) {
  const draft = drafts()[id];
  closeEditor(id);
  if (draft !== undefined) rename(id, draft.trim());
}
