import { action, batch, computed, signal } from 'thane';
import { deleteTask, fetchTasks, renameTask, restoreTask, setDone } from '../api.js';

export type Task = { id: number; title: string; done: boolean };
type Kind = 'rename' | 'done' | 'delete' | 'restore';
type Op = {
  seq: number;
  kind: Kind;
  id: number;
  name: string;
  value: string | boolean;
  before: string | boolean;
  record: Task | null;
  isUndo: boolean;
  of: number;
  status: 'air' | 'accepted' | 'declined';
  readBy: number;
  settled: boolean;
};

const base = signal<Task[]>([]);
const loadState = signal<'loading' | 'error' | 'ok'>('loading');
const loadError = signal('');
const ops = signal<Op[]>([]);
const messageText = signal('');
const draftMap = signal<Record<number, string>>({});

let seq = 0;
let fetchSeq = 0;
let applied = 0;

export const state = loadState;
export const errorText = loadError;
export const message = messageText;
export const drafts = draftMap;

export const tasks = computed(() => {
  const map = new Map<number, Task>(base().map((task) => [task.id, { ...task }]));
  for (const op of ops()) {
    if (op.status === 'declined' || op.settled) continue;
    const task = map.get(op.id);
    if (op.kind === 'delete') map.delete(op.id);
    else if (op.kind === 'restore') map.set(op.id, { ...(op.record as Task) });
    else if (task && op.kind === 'rename') task.title = op.value as string;
    else if (task && op.kind === 'done') task.done = op.value as boolean;
  }
  return [...map.values()].sort((a, b) => a.id - b.id);
});

export const rows = computed(() =>
  tasks().map((task) => ({ id: task.id, title: task.title, done: task.done, label: task.done ? `${task.title} (done)` : task.title })),
);
export const count = computed(() => `${tasks().filter((task) => task.done).length} of ${tasks().length} done`);
export const saving = computed(() => (ops().some((op) => op.status === 'air') ? 'saving' : ''));

const undoable = computed(() => {
  const all = ops();
  const changes = all.filter((op) => !op.isUndo && op.status !== 'declined');
  return changes.filter(
    (op, i) =>
      changes.length - 1 - i < 5 && !all.some((u) => u.isUndo && u.of === op.seq && u.status !== 'declined'),
  );
});
export const undoCount = computed(() => undoable().length);
export const undoLabel = computed(() => `Undo (${undoable().length})`);

const current = (id: number): Task | undefined => tasks().find((task) => task.id === id);

const failText = (kind: Kind, op: Op, error: unknown): string => {
  const reason = error instanceof Error ? error.message : String(error);
  if (kind === 'rename') return `could not rename "${op.name}": ${reason}`;
  if (kind === 'done') return `could not mark "${op.name}" ${op.value ? 'done' : 'not done'}: ${reason}`;
  if (kind === 'delete') return `could not delete "${op.name}": ${reason}`;
  return `could not restore "${op.name}": ${reason}`;
};

const patch = (s: number, change: Partial<Op>) => ops(ops().map((op) => (op.seq === s ? { ...op, ...change } : op)));

const applyFetched = (id: number, list: Task[]) => {
  if (id <= applied) return;
  applied = id;
  batch(() => {
    base(list);
    ops(ops().map((op) => (op.status === 'accepted' && op.readBy <= id ? { ...op, settled: true } : op)));
    loadError('');
    loadState('ok');
  });
};
const failedFetched = (id: number, error: unknown, first: boolean) => {
  if (id < applied) return;
  const reason = error instanceof Error ? error.message : String(error);
  batch(() => {
    if (first) {
      loadError(reason);
      loadState('error');
    } else {
      messageText(`could not reload: ${reason}`);
    }
  });
};

const pull = action(async (id: number, first: boolean) => {
  let list: Task[];
  try {
    list = await fetchTasks();
  } catch (error) {
    failedFetched(id, error, first);
    return;
  }
  applyFetched(id, list);
});

export const load = () => {
  loadState('loading');
  void pull(++fetchSeq, true);
};

const accepted = (s: number) => {
  const id = ++fetchSeq;
  batch(() => patch(s, { status: 'accepted', readBy: id }));
  void pull(id, false);
};
const declined = (s: number, error: unknown) => {
  const op = ops().find((one) => one.seq === s);
  if (!op) return;
  batch(() => {
    patch(s, { status: 'declined' });
    messageText(failText(op.kind, op, error));
  });
};

const persist = action(async (op: Op) => {
  try {
    if (op.kind === 'rename') await renameTask(op.id, op.value as string);
    else if (op.kind === 'done') await setDone(op.id, op.value as boolean);
    else if (op.kind === 'delete') await deleteTask(op.id);
    else await restoreTask(op.id);
  } catch (error) {
    declined(op.seq, error);
    return;
  }
  accepted(op.seq);
});

const send = (op: Op) => {
  batch(() => {
    messageText('');
    ops([...ops(), op]);
  });
  void persist(op);
};

const make = (kind: Kind, id: number, name: string, value: string | boolean, before: string | boolean, record: Task | null, of: number): Op => ({
  seq: ++seq,
  kind,
  id,
  name,
  value,
  before,
  record,
  isUndo: of > 0,
  of,
  status: 'air',
  readBy: 0,
  settled: false,
});

export const toggle = (id: number) => {
  const task = current(id);
  if (!task) return;
  send(make('done', id, task.title, !task.done, task.done, null, 0));
};
export const remove = (id: number) => {
  const task = current(id);
  if (!task) return;
  send(make('delete', id, task.title, true, true, { ...task }, 0));
};
export const rename = (id: number, title: string) => {
  const task = current(id);
  const next = title.trim();
  if (!task || next === '' || next === task.title) return;
  send(make('rename', id, task.title, next, task.title, null, 0));
};
export const undo = () => {
  const target = undoable().at(-1);
  if (!target) return;
  const task = current(target.id);
  if (target.kind === 'delete') {
    const record = target.record as Task;
    send(make('restore', target.id, record.title, true, false, record, target.seq));
  } else if (task) {
    send(make(target.kind, target.id, task.title, target.before, target.value, null, target.seq));
  }
};

export const edit = (id: number) => {
  const task = current(id);
  if (task && draftMap()[id] === undefined) draftMap({ ...draftMap(), [id]: task.title });
};
export const setDraft = (id: number, text: string) => draftMap({ ...draftMap(), [id]: text });
export const cancel = (id: number) => {
  const next = { ...draftMap() };
  delete next[id];
  draftMap(next);
};
export const save = (id: number) => {
  const text = draftMap()[id];
  if (text === undefined) return;
  batch(() => {
    cancel(id);
    rename(id, text);
  });
};
