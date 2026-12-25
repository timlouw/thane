import { action, computed, effect, signal, untrack } from 'thane';
import { deleteTask, fetchTasks, renameTask, restoreTask, setDone, type Task } from '../api.js';

type Field = 'title' | 'done' | 'deleted';

/** One change or undo, in the order they were made */
type Change = {
  n: number;
  taskId: number;
  field: Field;
  value: string | boolean;
  /** what the task showed before it */
  prev: string | boolean;
  /** the whole task as it showed before it */
  before: Task;
  /** the change an undo takes back */
  undoes: number | null;
  status: 'saving' | 'accepted' | 'declined';
  /** the read that was asked after its save was accepted */
  read: number;
};

// how many reads were asked after an accepted save
let asked = 0;
let made = 0;

export const reads = computed(async () => {
  const seq = asked;
  return { seq, rows: await fetchTasks() };
});

const changes = signal<Change[]>([]);
export const message = signal('');

export const saving = computed(() => changes().some((change) => change.status === 'saving'));

/** The list last read, with every change that no read has confirmed yet on top */
export const shown = computed(() => {
  const loaded = reads();
  const seq = loaded?.seq ?? 0;
  const tasks = new Map((loaded?.rows ?? []).map((task) => [task.id, { ...task }]));
  const latest = new Map<string, Change>();
  const open = new Set<string>();
  for (const change of changes()) {
    if (change.status === 'declined') continue;
    const key = `${change.taskId} ${change.field}`;
    latest.set(key, change);
    if (change.status === 'saving' || change.read > seq) open.add(key);
  }
  const choices = [...latest].filter(([key]) => open.has(key)).map(([, change]) => change);
  for (const change of choices) {
    if (change.field !== 'deleted') continue;
    if (change.value) tasks.delete(change.taskId);
    else if (!tasks.has(change.taskId)) tasks.set(change.taskId, { ...change.before });
  }
  for (const change of choices) {
    const task = tasks.get(change.taskId);
    if (!task) continue;
    if (change.field === 'title') task.title = String(change.value);
    if (change.field === 'done') task.done = change.value === true;
  }
  return [...tasks.values()].sort((a, b) => a.id - b.id);
});

/** The changes Undo can take back, oldest first: the history replayed without what was declined */
export const undoable = computed(() => {
  let stack: Change[] = [];
  for (const change of changes()) {
    if (change.status === 'declined') continue;
    if (change.undoes === null) stack = [...stack, change].slice(-5);
    else stack = stack.filter((one) => one.n !== change.undoes);
  }
  return stack;
});

/** The history as had `gone` never been made: what came after it showed what came before it */
const without = (all: Change[], gone: Change): Change[] => {
  let followed = false;
  return all.map((change) => {
    if (change.n === gone.n) return { ...change, status: 'declined' };
    if (followed || change.n < gone.n || change.taskId !== gone.taskId || change.status === 'declined') return change;
    const before = gone.field === 'deleted' ? change.before : { ...change.before, [gone.field]: gone.prev };
    if (change.field !== gone.field) return { ...change, before };
    followed = true;
    return { ...change, before, prev: gone.prev };
  });
};

const send = (change: Change) => {
  if (change.field === 'title') return renameTask(change.taskId, String(change.value));
  if (change.field === 'done') return setDone(change.taskId, change.value === true);
  return change.value ? deleteTask(change.taskId) : restoreTask(change.taskId);
};

const failure = (change: Change) => {
  const name = `"${change.before.title}"`;
  if (change.field === 'title') return `could not rename ${name}`;
  if (change.field === 'done') return `could not mark ${name} ${change.value ? 'done' : 'not done'}`;
  return `could not ${change.value ? 'delete' : 'restore'} ${name}`;
};

export const save = action(async (change: Change) => {
  try {
    await send(change);
  } catch (error) {
    // read again: an earlier decline may have changed what this one showed before
    const current = changes().find((one) => one.n === change.n) ?? change;
    changes(without(changes(), current));
    message(`${failure(change)}: ${(error as Error).message}`);
    return;
  }
  asked += 1;
  const read = asked;
  changes(changes().map((one) => (one.n === change.n ? { ...one, status: 'accepted', read } : one)));
  reads.reload();
});

const make = (made_: Omit<Change, 'n' | 'status' | 'read'>) => {
  made += 1;
  const change: Change = { ...made_, n: made, status: 'saving', read: 0 };
  message('');
  changes([...changes(), change]);
  save(change);
};

const find = (id: number) => shown().find((task) => task.id === id);

export const toggle = (id: number) => {
  const task = find(id);
  if (task) make({ taskId: id, field: 'done', value: !task.done, prev: task.done, before: task, undoes: null });
};

export const remove = (id: number) => {
  const task = find(id);
  if (task) make({ taskId: id, field: 'deleted', value: true, prev: false, before: task, undoes: null });
};

export const rename = (id: number, title: string) => {
  const task = find(id);
  const next = title.trim();
  if (task && next && next !== task.title) {
    make({ taskId: id, field: 'title', value: next, prev: task.title, before: task, undoes: null });
  }
};

export const undo = () => {
  const target = undoable().at(-1);
  if (!target) return;
  const { taskId, field, n } = target;
  const task = find(taskId) ?? target.before;
  if (field === 'deleted') make({ taskId, field, value: false, prev: true, before: task, undoes: n });
  else make({ taskId, field, value: target.prev, prev: task[field], before: task, undoes: n });
};

effect(() => {
  const error = reads.error();
  // a failed first load has its own place on the page
  if (error && untrack(() => reads()) !== undefined) message(`could not reload: ${error.message}`);
});
