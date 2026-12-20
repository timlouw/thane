import { action, batch, computed, signal } from 'thane';
import { deleteTask, fetchTasks, renameTask, restoreTask, setDone } from '../api.js';

export type Task = { id: number; title: string; done: boolean };

type Change = {
  id: number;
  kind: 'rename' | 'done' | 'delete' | 'restore';
  taskId: number;
  title: string;
  done: boolean;
  snap: Task;
  label: string;
  prevTitle: string;
  prevDone: boolean;
  isUndo: boolean;
  undoes: number;
  status: 'air' | 'accepted' | 'settled' | 'declined';
  undone: boolean;
};

const server = signal<Task[]>([]);
const changes = signal<Change[]>([]);
export const phase = signal<'loading' | 'error' | 'ready'>('loading');
export const firstError = signal('');
export const message = signal('');
let latest = 0;
let counter = 0;

export const shown = computed(() => {
  let rows = server();
  for (const c of changes()) {
    if (c.status !== 'air' && c.status !== 'accepted') continue;
    if (c.kind === 'rename') rows = rows.map((t) => (t.id === c.taskId ? { ...t, title: c.title } : t));
    else if (c.kind === 'done') rows = rows.map((t) => (t.id === c.taskId ? { ...t, done: c.done } : t));
    else if (c.kind === 'delete') rows = rows.filter((t) => t.id !== c.taskId);
    else if (!rows.some((t) => t.id === c.taskId)) rows = [...rows, c.snap].sort((a, b) => a.id - b.id);
  }
  return rows;
});
export const doneCount = computed(() => shown().filter((t) => t.done).length);
export const saving = computed(() => changes().some((c) => c.status === 'air'));
const undoable = computed(() =>
  changes()
    .filter((c) => !c.isUndo && c.status !== 'declined')
    .slice(-5)
    .filter((c) => !c.undone),
);
export const undoCount = computed(() => undoable().length);

const patch = (id: number, p: Partial<Change>) => changes(changes().map((c) => (c.id === id ? { ...c, ...p } : c)));

const describe = (c: Change): string => {
  if (c.kind === 'rename') return `rename "${c.label}"`;
  if (c.kind === 'done') return `mark "${c.label}" ${c.done ? 'done' : 'not done'}`;
  if (c.kind === 'delete') return `delete "${c.label}"`;
  return `restore "${c.label}"`;
};

export const reload = action(async () => {
  latest += 1;
  const seq = latest;
  const covered = changes()
    .filter((c) => c.status === 'accepted')
    .map((c) => c.id);
  try {
    const rows = await fetchTasks();
    if (seq !== latest) return;
    batch(() => {
      server(rows);
      changes(changes().map((c) => (covered.includes(c.id) ? { ...c, status: 'settled' } : c)));
      phase('ready');
    });
  } catch (e) {
    if (seq !== latest) return;
    const text = (e as Error).message;
    if (phase() === 'ready') message(`could not reload: ${text}`);
    else {
      firstError(text);
      phase('error');
    }
  }
});

export const retry = () => {
  phase('loading');
  reload();
};

const send = action(async (c: Change) => {
  let failed = '';
  let ok = false;
  try {
    if (c.kind === 'rename') await renameTask(c.taskId, c.title);
    else if (c.kind === 'done') await setDone(c.taskId, c.done);
    else if (c.kind === 'delete') await deleteTask(c.taskId);
    else await restoreTask(c.taskId);
    ok = true;
  } catch (e) {
    failed = (e as Error).message;
  }
  if (ok) {
    patch(c.id, { status: 'accepted' });
    reload();
  } else {
    batch(() => {
      patch(c.id, { status: 'declined' });
      if (c.isUndo) patch(c.undoes, { undone: false });
      message(`could not ${describe(c)}: ${failed}`);
    });
  }
});

const make = (task: Task, p: Partial<Change>): Change => {
  counter += 1;
  return {
    id: counter,
    kind: 'rename',
    taskId: task.id,
    title: task.title,
    done: task.done,
    snap: task,
    label: task.title,
    prevTitle: task.title,
    prevDone: task.done,
    isUndo: false,
    undoes: 0,
    status: 'air',
    undone: false,
    ...p,
  };
};

const submit = (c: Change) => {
  batch(() => {
    message('');
    changes([...changes(), c]);
  });
  send(c);
};

export const toggle = (task: Task) => submit(make(task, { kind: 'done', done: !task.done }));
export const remove = (task: Task) => submit(make(task, { kind: 'delete' }));
export const rename = (task: Task, title: string) => {
  if (title === '' || title === task.title) return;
  submit(make(task, { kind: 'rename', title }));
};

export const undo = () => {
  const target = undoable()[undoable().length - 1];
  if (!target) return;
  const now = shown().find((t) => t.id === target.taskId) ?? target.snap;
  const p: Partial<Change> = { isUndo: true, undoes: target.id };
  let c: Change;
  if (target.kind === 'rename') c = make(now, { ...p, kind: 'rename', title: target.prevTitle });
  else if (target.kind === 'done') c = make(now, { ...p, kind: 'done', done: target.prevDone });
  else if (target.kind === 'delete') c = make(target.snap, { ...p, kind: 'restore' });
  else c = make(now, { ...p, kind: 'delete' });
  batch(() => {
    patch(target.id, { undone: true });
    submit(c);
  });
};
