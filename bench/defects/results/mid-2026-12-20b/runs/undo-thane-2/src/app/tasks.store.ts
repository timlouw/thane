import { action, computed, signal } from 'thane';
import { deleteTask, fetchTasks, renameTask, restoreTask, setDone, type Task } from '../api.js';

type Change = {
  seq: number;
  kind: 'rename' | 'done' | 'delete' | 'restore';
  id: number;
  title: string;
  done: boolean;
  before: Task;
  name: string;
  undo: boolean;
  target: number;
  declined: boolean;
  settled: boolean;
  acceptTick: number;
};

const LIMIT = 5;

export const status = signal<'loading' | 'error' | 'ready'>('loading');
export const loadError = signal('');
const base = signal<Task[]>([]);
export const log = signal<Change[]>([]);
export const message = signal('');
const inAir = signal(0);
const counter = signal(0);
const ticks = signal(0);
const applied = signal(0);
const fetchCount = signal(0);
export const drafts = signal<Record<number, string>>({});

function apply(rows: Task[], c: Change): Task[] {
  if (c.kind === 'rename') return rows.map((r) => (r.id === c.id ? { ...r, title: c.title } : r));
  if (c.kind === 'done') return rows.map((r) => (r.id === c.id ? { ...r, done: c.done } : r));
  if (c.kind === 'delete') return rows.filter((r) => r.id !== c.id);
  if (rows.some((r) => r.id === c.id)) return rows;
  return [...rows, c.before].sort((a, b) => a.id - b.id);
}

export const shown = computed(() =>
  log()
    .filter((c) => !c.declined && !c.settled)
    .reduce(apply, base()),
);
export const doneCount = computed(() => shown().filter((r) => r.done).length);
export const saving = computed(() => inAir() > 0);

const stack = computed(() => {
  const ids: number[] = [];
  for (const c of log()) {
    if (c.declined) continue;
    if (c.undo) {
      const at = ids.indexOf(c.target);
      if (at >= 0) ids.splice(at, 1);
    } else {
      ids.push(c.seq);
      if (ids.length > LIMIT) ids.shift();
    }
  }
  return ids;
});
export const undoCount = computed(() => stack().length);

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

function what(c: Change): string {
  if (c.kind === 'rename') return `rename "${c.name}"`;
  if (c.kind === 'delete') return `delete "${c.name}"`;
  if (c.kind === 'restore') return `restore "${c.name}"`;
  return `mark "${c.name}" ${c.done ? 'done' : 'not done'}`;
}

const patch = (seq: number, fields: Partial<Change>) =>
  log(log().map((c) => (c.seq === seq ? { ...c, ...fields } : c)));

export const load = action(async () => {
  status('loading');
  try {
    base(await fetchTasks());
    status('ready');
  } catch (e) {
    loadError(messageOf(e));
    status('error');
  }
});

const read = action(async (tick: number, id: number) => {
  try {
    const rows = await fetchTasks();
    if (id > applied()) {
      applied(id);
      base(rows);
    }
    log(log().map((c) => (c.acceptTick > 0 && c.acceptTick <= tick ? { ...c, settled: true } : c)));
  } catch (e) {
    const covered = log().filter((c) => !c.declined && !c.settled && c.acceptTick > 0 && c.acceptTick <= tick);
    base(covered.reduce(apply, base()));
    log(log().map((c) => (c.acceptTick > 0 && c.acceptTick <= tick ? { ...c, settled: true } : c)));
    message(`could not reload: ${messageOf(e)}`);
  }
});

const save = action(async (c: Change) => {
  inAir(inAir() + 1);
  try {
    if (c.kind === 'rename') await renameTask(c.id, c.title);
    else if (c.kind === 'done') await setDone(c.id, c.done);
    else if (c.kind === 'delete') await deleteTask(c.id);
    else await restoreTask(c.id);
  } catch (e) {
    inAir(inAir() - 1);
    patch(c.seq, { declined: true });
    message(`could not ${what(c)}: ${messageOf(e)}`);
    return;
  }
  inAir(inAir() - 1);
  ticks(ticks() + 1);
  const tick = ticks();
  patch(c.seq, { acceptTick: tick });
  fetchCount(fetchCount() + 1);
  read(tick, fetchCount());
});

function make(kind: Change['kind'], row: Task, fields: Partial<Change>) {
  message('');
  counter(counter() + 1);
  const c: Change = {
    seq: counter(),
    kind,
    id: row.id,
    title: row.title,
    done: row.done,
    before: row,
    name: row.title,
    undo: false,
    target: 0,
    declined: false,
    settled: false,
    acceptTick: 0,
    ...fields,
  };
  log([...log(), c]);
  save(c);
}

const find = (id: number) => shown().find((r) => r.id === id);

export function toggle(id: number) {
  const row = find(id);
  if (row) make('done', row, { done: !row.done });
}

export function remove(id: number) {
  const row = find(id);
  if (row) make('delete', row, {});
}

export function edit(id: number) {
  const row = find(id);
  if (row) drafts({ ...drafts(), [id]: row.title });
}

export function typing(id: number, text: string) {
  drafts({ ...drafts(), [id]: text });
}

function close(id: number) {
  const next = { ...drafts() };
  delete next[id];
  drafts(next);
}

export function cancel(id: number) {
  close(id);
}

export function commit(id: number) {
  const text = (drafts()[id] ?? '').trim();
  close(id);
  const row = find(id);
  if (row && text !== '' && text !== row.title) make('rename', row, { title: text });
}

export function undo() {
  const top = stack()[stack().length - 1];
  const target = log().find((c) => c.seq === top);
  if (!target) return;
  const now = find(target.id) ?? target.before;
  const fields: Partial<Change> = { undo: true, target: target.seq, name: now.title };
  if (target.kind === 'rename') make('rename', now, { ...fields, title: target.before.title });
  else if (target.kind === 'done') make('done', now, { ...fields, done: target.before.done });
  else if (target.kind === 'delete') make('restore', target.before, { ...fields, name: target.before.title });
  else make('delete', now, fields);
}
