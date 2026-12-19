import { action, computed, signal } from 'thane';
import { deleteTask, fetchTasks, renameTask, restoreTask, setDone, type Task } from '../api.js';

type Kind = 'rename' | 'done' | 'delete' | 'restore';
type Change = {
  seq: number;
  kind: Kind;
  id: number;
  value: string | boolean;
  prev: string | boolean;
  before: string;
  snap: Task;
  undoOf: number | undefined;
  status: 'pending' | 'accepted' | 'declined';
  acc: number;
  retired: boolean;
};
type Entry = { task: Task; deleted: boolean };

const server = signal<Task[]>([]);
const history = signal<Change[]>([]);
export const loadState = signal<'loading' | 'error' | 'ready'>('loading');
export const loadError = signal('');
export const message = signal('');
export const editing = signal<Record<number, string>>({});

let tick = 0;
let seq = 0;
let applied = 0;

const entries = computed(() => {
  const map = new Map<number, Entry>();
  for (const task of server()) map.set(task.id, { task: { ...task }, deleted: false });
  const active = history().filter((c) => c.status !== 'declined' && !c.retired);
  for (const c of active) if (!map.has(c.id)) map.set(c.id, { task: { ...c.snap }, deleted: false });
  for (const c of active) {
    const e = map.get(c.id);
    if (!e) continue;
    if (c.kind === 'rename') e.task.title = c.value as string;
    else if (c.kind === 'done') e.task.done = c.value as boolean;
    else e.deleted = c.kind === 'delete';
  }
  return map;
});

const shown = computed(() =>
  [...entries().values()].filter((e) => !e.deleted).map((e) => e.task).sort((a, b) => a.id - b.id),
);

export const rowIds = computed(() => shown().map((t) => t.id));
export const count = computed(() => `${shown().filter((t) => t.done).length} of ${shown().length} done`);
export const saving = computed(() => (history().some((c) => c.status === 'pending') ? 'saving' : ''));

const stack = computed(() => {
  const st: number[] = [];
  for (const c of history()) {
    if (c.status === 'declined') continue;
    if (c.undoOf === undefined) {
      st.push(c.seq);
      if (st.length > 5) st.shift();
    } else {
      const i = st.indexOf(c.undoOf);
      if (i >= 0) st.splice(i, 1);
    }
  }
  return st;
});
export const undoCount = computed(() => stack().length);

export const titleOf = (id: number) => entries().get(id)?.task.title ?? '';
export const label = (id: number) => {
  const t = entries().get(id)?.task;
  return t ? `${t.title}${t.done ? ' (done)' : ''}` : '';
};
export const isDone = (id: number) => entries().get(id)?.task.done === true;

const verb = (c: Change) =>
  c.kind === 'rename'
    ? 'rename'
    : c.kind === 'done'
      ? c.value
        ? 'mark done'
        : 'mark not done'
      : c.kind === 'delete'
        ? 'delete'
        : 'restore';

const update = (s: number, patch: Partial<Change>) =>
  history(history().map((c) => (c.seq === s ? { ...c, ...patch } : c)));

const applyFetch = (start: number, rows: Task[]) => {
  if (start <= applied) return;
  applied = start;
  server(rows);
  history(history().map((c) => (c.status === 'accepted' && c.acc < start ? { ...c, retired: true } : c)));
  loadState('ready');
};
const read = action(async (first: boolean) => {
  const start = ++tick;
  try {
    applyFetch(start, await fetchTasks());
  } catch (e) {
    const text = e instanceof Error ? e.message : String(e);
    if (first) {
      loadError(text);
      loadState('error');
    } else message(`could not reload: ${text}`);
  }
});

export const load = () => {
  loadState('loading');
  read(true);
};

const accepted = (s: number) => {
  update(s, { status: 'accepted', acc: ++tick });
  read(false);
};
const declined = (c: Change, e: unknown) => {
  update(c.seq, { status: 'declined' });
  message(`could not ${verb(c)} "${c.before}": ${e instanceof Error ? e.message : String(e)}`);
};

const send = action(async (c: Change) => {
  try {
    if (c.kind === 'rename') await renameTask(c.id, c.value as string);
    else if (c.kind === 'done') await setDone(c.id, c.value as boolean);
    else if (c.kind === 'delete') await deleteTask(c.id);
    else await restoreTask(c.id);
    accepted(c.seq);
  } catch (e) {
    declined(c, e);
  }
});

const make = (kind: Kind, id: number, value: string | boolean, prev: string | boolean, undoOf?: number) => {
  const e = entries().get(id);
  if (!e) return;
  const c: Change = {
    seq: ++seq,
    kind,
    id,
    value,
    prev,
    before: e.task.title,
    snap: { ...e.task },
    undoOf,
    status: 'pending',
    acc: 0,
    retired: false,
  };
  message('');
  history([...history(), c]);
  send(c);
};

export const toggle = (id: number) => {
  const e = entries().get(id);
  if (e) make('done', id, !e.task.done, e.task.done);
};
export const remove = (id: number) => {
  const e = entries().get(id);
  if (e) make('delete', id, true, false);
};
export const undo = () => {
  const top = stack()[stack().length - 1];
  const t = history().find((c) => c.seq === top);
  if (!t) return;
  if (t.kind === 'rename') make('rename', t.id, t.prev, t.value, t.seq);
  else if (t.kind === 'done') make('done', t.id, t.prev, t.value, t.seq);
  else make('restore', t.id, false, true, t.seq);
};

export const openEditor = (id: number) => editing({ ...editing(), [id]: titleOf(id) });
export const setDraft = (id: number, text: string) => editing({ ...editing(), [id]: text });
const closeEditor = (id: number) => {
  const next = { ...editing() };
  delete next[id];
  editing(next);
};
export const cancelEdit = closeEditor;
export const saveEdit = (id: number) => {
  const text = (editing()[id] ?? '').trim();
  closeEditor(id);
  const current = titleOf(id);
  if (text === '' || text === current) return;
  make('rename', id, text, current);
};
