import { action, computed, signal } from 'thane';
import { deleteTask, fetchTasks, renameTask, restoreTask, setDone, type Task } from '../api.js';

type Op =
  | { kind: 'title'; value: string }
  | { kind: 'done'; value: boolean }
  | { kind: 'gone'; value: boolean };

/** One click that saves something: a change, or the undo of one */
type Change = {
  n: number;
  id: number;
  op: Op;
  /** what taking it back sets */
  back: Op;
  /** the title the task showed before it */
  label: string;
  /** the change this one takes back */
  undoOf?: number;
  state: 'saving' | 'accepted' | 'declined';
  /** the number of the read asked when the save was accepted */
  read: number;
  /** the list read from the server has taken over from it */
  retired: boolean;
};

type State = {
  /** the newest read that answered after the first load */
  latest: { asked: number; rows: Task[] } | null;
  /** every click, in order */
  log: Change[];
  /** tasks as the server last had them, for a row that comes back */
  known: ReadonlyMap<number, Task>;
  message: string;
};

export const first = computed(async () => await fetchTasks());

const state = signal<State>({ latest: null, log: [], known: new Map(), message: '' });
let reads = 0; // the first load is read 0

const base = computed(() => state().latest?.rows ?? first() ?? []);

/** every task that can be shown, with the choices in force, and whether it is deleted */
const tasks = computed(() => {
  const { log, known } = state();
  const found = new Map<number, Task & { gone: boolean }>();
  for (const task of base()) found.set(task.id, { ...task, gone: false });
  for (const { id, op, state: saved, retired } of log) {
    if (retired || saved === 'declined') continue;
    let task = found.get(id);
    if (!task) {
      const before = known.get(id);
      if (!before) continue;
      task = { ...before, gone: true };
      found.set(id, task);
    }
    if (op.kind === 'title') task.title = op.value;
    else if (op.kind === 'done') task.done = op.value;
    else task.gone = op.value;
  }
  return found;
});

export const rows = computed(() =>
  [...tasks().values()].filter((task) => !task.gone).sort((a, b) => a.id - b.id),
);

/** the changes Undo can take back, oldest first: as if no declined click had been made */
const history = computed(() => {
  const list: Change[] = [];
  for (const change of state().log) {
    if (change.state === 'declined') continue;
    if (change.undoOf === undefined) {
      list.push(change);
      if (list.length > 5) list.shift();
    } else {
      const at = list.findIndex((one) => one.n === change.undoOf);
      if (at >= 0) list.splice(at, 1);
    }
  }
  return list;
});

export const undoable = computed(() => history().length);
export const saving = computed(() => state().log.some((change) => change.state === 'saving'));
export const message = computed(() => state().message);

/** retires the choices of a task's field once all of them are declined, or accepted and read back */
const retire = (next: State): State => {
  const asked = next.latest?.asked ?? 0;
  const field = (change: Change) => `${change.op.kind} ${change.id}`;
  const open = new Set(
    next.log
      .filter((change) => change.state === 'saving' || (change.state === 'accepted' && change.read > asked))
      .map(field),
  );
  return {
    ...next,
    log: next.log.map((change) => (change.retired || open.has(field(change)) ? change : { ...change, retired: true })),
  };
};

const send = async (id: number, op: Op): Promise<void> => {
  if (op.kind === 'title') await renameTask(id, op.value);
  else if (op.kind === 'done') await setDone(id, op.value);
  else if (op.value) await deleteTask(id);
  else await restoreTask(id);
};

const failure = ({ op, label }: Change): string => {
  if (op.kind === 'title') return `could not rename "${label}"`;
  if (op.kind === 'done') return `could not mark "${label}" ${op.value ? 'done' : 'not done'}`;
  return `could not ${op.value ? 'delete' : 'restore'} "${label}"`;
};

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

const save = action(async (change: Change) => {
  try {
    await send(change.id, change.op);
  } catch (error) {
    const now = state();
    state(
      retire({
        ...now,
        log: now.log.map((one) => (one.n === change.n ? { ...one, state: 'declined' } : one)),
        message: `${failure(change)}: ${reason(error)}`,
      }),
    );
    return;
  }
  const asked = ++reads;
  const now = state();
  const known = new Map(now.known);
  const task = known.get(change.id);
  if (task && change.op.kind !== 'gone') known.set(change.id, { ...task, [change.op.kind]: change.op.value });
  state({
    ...now,
    known,
    log: now.log.map((one) => (one.n === change.n ? { ...one, state: 'accepted', read: asked } : one)),
  });
  try {
    const answer = await fetchTasks();
    const then = state();
    if (asked < (then.latest?.asked ?? 0)) return;
    const seen = new Map(then.known);
    for (const one of answer) seen.set(one.id, one);
    state(retire({ ...then, latest: { asked, rows: answer }, known: seen }));
  } catch (error) {
    state({ ...state(), message: `could not reload: ${reason(error)}` });
  }
});

const make = (id: number, op: Op, back: Op, undoOf?: number) => {
  const task = tasks().get(id);
  if (!task) return;
  const now = state();
  const change: Change = {
    n: now.log.length,
    id,
    op,
    back,
    label: task.title,
    ...(undoOf === undefined ? {} : { undoOf }),
    state: 'saving',
    read: 0,
    retired: false,
  };
  const known = new Map(now.known);
  if (!known.has(id)) known.set(id, { id, title: task.title, done: task.done });
  state({ ...now, known, log: [...now.log, change], message: '' });
  save(change);
};

export const toggle = (id: number) => {
  const task = tasks().get(id);
  if (task) make(id, { kind: 'done', value: !task.done }, { kind: 'done', value: task.done });
};

export const remove = (id: number) => make(id, { kind: 'gone', value: true }, { kind: 'gone', value: false });

export const rename = (id: number, to: string) => {
  const task = tasks().get(id);
  const title = to.trim();
  if (task && title && title !== task.title) {
    make(id, { kind: 'title', value: title }, { kind: 'title', value: task.title });
  }
};

export const undo = () => {
  const last = history().at(-1);
  if (last) make(last.id, last.back, last.op, last.n);
};
