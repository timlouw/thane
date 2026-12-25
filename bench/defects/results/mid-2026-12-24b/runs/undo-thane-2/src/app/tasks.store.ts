import { action, computed, effect, signal, untrack, type Signal } from 'thane';
import { deleteTask, fetchTasks, renameTask, restoreTask, setDone, type Task } from '../api.js';

// One click that is saved: a change, or the undo of one. It sets one field of one task
type Op = {
  n: number;
  id: number;
  field: 'title' | 'done' | 'deleted';
  value: string | boolean;
  /** what the field showed before, and the op that showed it */
  was: string | boolean;
  from: number | undefined;
  /** the title the task showed before, and the op that showed it */
  name: string;
  nameFrom: number | undefined;
  /** the change this undo takes back */
  undoes: number | undefined;
  declined: boolean;
  /** 0 while the save is in the air, then the order in which it was accepted */
  accepted: number;
};

const ops = signal<readonly Op[]>([]);
export const message = signal('');

// Every task as it was last read: a deleted one is restored from here
const known = new Map<number, Task>();
let acceptedCount = 0;
let opCount = 0;

// A read holds every save that was accepted before it was asked
export const loaded = computed(async () => {
  const upTo = acceptedCount;
  const rows = await fetchTasks();
  for (const row of rows) known.set(row.id, row);
  return { rows, upTo };
});

const latest = (id: number, field: Op['field']) =>
  ops().findLast((op) => op.id === id && op.field === field && !op.declined);

export const shown = computed((): Task[] => {
  const read = loaded();
  if (!read) return [];
  const rows = new Map(read.rows.map((row) => [row.id, row]));
  const ids = new Set([...rows.keys(), ...ops().map((op) => op.id)]);
  // A field shows its latest choice until every save of it has been read
  const unread = (id: number, field: Op['field']) =>
    ops().some(
      (op) => op.id === id && op.field === field && !op.declined && (op.accepted === 0 || op.accepted > read.upTo),
    );
  return [...ids]
    .sort((a, b) => a - b)
    .flatMap((id) => {
      const row = rows.get(id);
      const deletion = latest(id, 'deleted');
      const present = deletion && unread(id, 'deleted') ? deletion.value === false : row !== undefined;
      const last = row ?? known.get(id);
      if (!present || !last) return [];
      const titled = latest(id, 'title');
      const marked = latest(id, 'done');
      return [
        {
          id,
          title: titled && (unread(id, 'title') || !row) ? String(titled.value) : last.title,
          done: marked && (unread(id, 'done') || !row) ? marked.value === true : last.done,
        },
      ];
    });
});

export const doneCount = computed(() => shown().filter((task) => task.done).length);
export const saving = computed(() => ops().some((op) => !op.declined && op.accepted === 0));

// The changes undo can take back, as the clicks that were not declined leave them
const undoable = computed(() => {
  let stack: Op[] = [];
  for (const op of ops()) {
    if (op.declined) continue;
    if (op.undoes === undefined) stack = [...stack, op].slice(-5);
    else stack = stack.filter((change) => change.n !== op.undoes);
  }
  return stack;
});
export const undoCount = computed(() => undoable().length);

const request = (op: Op) => {
  if (op.field === 'title') return renameTask(op.id, String(op.value));
  if (op.field === 'done') return setDone(op.id, op.value === true);
  return op.value === true ? deleteTask(op.id) : restoreTask(op.id);
};

const failure = (op: Op) => {
  const name = `"${op.name}"`;
  if (op.field === 'title') return `could not rename ${name}`;
  if (op.field === 'done') return `could not mark ${name} ${op.value ? 'done' : 'not done'}`;
  return `could not ${op.value ? 'delete' : 'restore'} ${name}`;
};

// What later ops saw of a declined one, they now see as it was before it
const decline = (n: number) => {
  const declined = ops().find((op) => op.n === n);
  if (!declined) return undefined;
  ops(
    ops().map((op) => {
      if (op.n === n) return { ...op, declined: true };
      let next = op;
      if (next.from === n) next = { ...next, was: declined.was, from: declined.from };
      if (next.nameFrom === n) next = { ...next, name: declined.name, nameFrom: declined.nameFrom };
      return next;
    }),
  );
  return declined;
};

const save = action(async (op: Op) => {
  try {
    await request(op);
  } catch (error) {
    const declined = decline(op.n);
    if (declined) message(`${failure(declined)}: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  const accepted = ++acceptedCount;
  ops(ops().map((one) => (one.n === op.n ? { ...one, accepted } : one)));
  loaded.reload();
});

const make = (task: Task, field: Op['field'], value: Op['value'], was: Op['was'], undoes?: number) => {
  const op: Op = {
    n: ++opCount,
    id: task.id,
    field,
    value,
    was,
    from: latest(task.id, field)?.n,
    name: task.title,
    nameFrom: latest(task.id, 'title')?.n,
    undoes,
    declined: false,
    accepted: 0,
  };
  message('');
  ops([...ops(), op]);
  save(op);
};

const taskOf = (id: number) => shown().find((task) => task.id === id);

export const toggle = (id: number) => {
  const task = taskOf(id);
  if (task) make(task, 'done', !task.done, task.done);
};

export const remove = (id: number) => {
  const task = taskOf(id);
  if (task) make(task, 'deleted', true, false);
};

export const undo = () => {
  const change = undoable().at(-1);
  if (!change) return;
  const task = taskOf(change.id) ?? known.get(change.id);
  if (!task) return;
  // A deleted row is not shown: it is named by the title it had
  const title = latest(change.id, 'title');
  const named = { ...task, title: taskOf(change.id)?.title ?? (title ? String(title.value) : task.title) };
  const now = change.field === 'title' ? named.title : change.field === 'done' ? task.done : change.value;
  make(named, change.field, change.was, now, change.n);
};

// The open editors, each with what is typed into it
export const editors = signal<ReadonlyMap<number, Signal<string>>>(new Map());

export const edit = (id: number) => {
  const task = taskOf(id);
  if (task && !editors().has(id)) editors(new Map([...editors(), [id, signal(task.title)]]));
};

export const cancel = (id: number) => {
  editors(new Map([...editors()].filter(([open]) => open !== id)));
};

export const rename = (id: number) => {
  const task = taskOf(id);
  const title = editors().get(id)?.().trim();
  cancel(id);
  if (task && title && title !== task.title) make(task, 'title', title, task.title);
};

// A first load that fails is shown in the list's place; a later read that fails is a message
effect(() => {
  const error = loaded.error();
  if (error && untrack(() => loaded())) message(`could not reload: ${error.message}`);
});
