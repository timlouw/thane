import { action, computed, signal } from 'thane';
import { deleteTask, fetchTasks, renameTask, restoreTask, setDone, type Task } from '../api.js';

type Value = string | boolean;
type Field = 'title' | 'done' | 'deleted';

// One click that saves something: a change, or an undo of one
type Change = {
  seq: number;
  id: number;
  field: Field;
  value: Value;
  before: Value; // what the field showed before it, as if no declined change had been made
  name: string; // the title the task showed before it, likewise
  undoes?: number;
  state: 'air' | 'accepted' | 'declined';
  acceptedAt?: number;
};

type Known = { task: Task; askedAt: number };
type Loaded = {
  rows: Task[];
  askedAt: number;
  known: ReadonlyMap<number, Known>; // every task as last read, deleted ones too
  failure?: { text: string; at: number };
};

// Orders clicks, reads and answers
let clock = 0;
let last: Loaded | undefined;

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export const tasks = computed(async (): Promise<Loaded> => {
  const askedAt = ++clock;
  try {
    const rows = await fetchTasks();
    const known = new Map(last?.known);
    for (const task of rows) known.set(task.id, { task, askedAt });
    last = { rows, askedAt, known };
    return last;
  } catch (error) {
    if (!last) throw error;
    // a read after a save: the rows stay as they are
    return { ...last, failure: { text: `could not reload: ${messageOf(error)}`, at: ++clock } };
  }
});

const changes = signal<Change[]>([]);
const clickedAt = signal(0);
const declined = signal({ text: '', at: 0 });

// Every task the page knows, with the user's choices over what was read
const all = computed(() => {
  const data = tasks();
  if (!data) return [];
  const live = changes().filter((change) => change.state !== 'declined');
  const inRead = new Set(data.rows.map((task) => task.id));
  const ids = new Set(inRead);
  for (const change of live) if (change.field === 'deleted') ids.add(change.id);
  return [...ids]
    .sort((a, b) => a - b)
    .flatMap((id) => {
      const known = data.known.get(id);
      if (!known) return [];
      // The latest choice shows until every change of the field has been read back
      const shown = (field: Field, read: Value, readAt: number) => {
        const group = live.filter((change) => change.id === id && change.field === field);
        const unread = group.some((change) => change.acceptedAt === undefined || change.acceptedAt > readAt);
        return unread ? group[group.length - 1]!.value : read;
      };
      return [
        {
          id,
          title: shown('title', known.task.title, known.askedAt) as string,
          done: shown('done', known.task.done, known.askedAt) as boolean,
          deleted: shown('deleted', !inRead.has(id), data.askedAt) as boolean,
        },
      ];
    });
});

export const rows = computed(() => all().filter((task) => !task.deleted));

// The changes Undo can take back, oldest first: the clicks replayed, without the declined ones
const undoable = computed(() => {
  let stack: Change[] = [];
  for (const change of changes()) {
    if (change.state === 'declined') continue;
    if (change.undoes === undefined) stack = [...stack, change].slice(-5);
    else stack = stack.filter((other) => other.seq !== change.undoes);
  }
  return stack;
});

export const undoCount = computed(() => undoable().length);
export const saving = computed(() => changes().some((change) => change.state === 'air'));

export const message = computed(() => {
  const failure = tasks()?.failure;
  const save = declined();
  const latest = failure && failure.at > save.at ? failure : save;
  return latest.at > clickedAt() ? latest.text : '';
});

const request = (change: Change): Promise<unknown> => {
  if (change.field === 'title') return renameTask(change.id, change.value as string);
  if (change.field === 'done') return setDone(change.id, change.value as boolean);
  return change.value ? deleteTask(change.id) : restoreTask(change.id);
};

const describe = (change: Change) => {
  const name = `"${change.name}"`;
  if (change.field === 'title') return `rename ${name}`;
  if (change.field === 'done') return `mark ${name} ${change.value ? 'done' : 'not done'}`;
  return `${change.value ? 'delete' : 'restore'} ${name}`;
};

// A declined change leaves the history as if it had never been made: what came after it started from what it did
const decline = (seq: number, reason: string) => {
  const list = changes();
  const failed = list.find((change) => change.seq === seq)!;
  const next = list.find(
    (change) =>
      change.seq > seq && change.id === failed.id && change.field === failed.field && change.state !== 'declined',
  );
  changes(
    list.map((change) => {
      if (change.seq === seq) return { ...change, state: 'declined' as const };
      if (change.id !== failed.id || change.seq < seq) return change;
      const renamed = failed.field === 'title' && (!next || change.seq <= next.seq);
      return {
        ...change,
        before: change.seq === next?.seq ? failed.before : change.before,
        name: renamed ? (failed.before as string) : change.name,
      };
    }),
  );
  declined({ text: `could not ${describe(failed)}: ${reason}`, at: ++clock });
};

const save = action(async (change: Change) => {
  try {
    await request(change);
  } catch (error) {
    decline(change.seq, messageOf(error));
    return;
  }
  const acceptedAt = ++clock;
  changes(
    changes().map((other) => (other.seq === change.seq ? { ...other, state: 'accepted' as const, acceptedAt } : other)),
  );
  tasks.reload();
});

const make = (id: number, field: Field, value: Value, undoes?: number) => {
  const task = all().find((one) => one.id === id);
  if (!task) return;
  const seq = ++clock;
  const change: Change = { seq, id, field, value, before: task[field], name: task.title, undoes, state: 'air' };
  clickedAt(seq);
  changes([...changes(), change]);
  save(change);
};

export const toggle = (id: number) => {
  const task = rows().find((one) => one.id === id);
  if (task) make(id, 'done', !task.done);
};

export const remove = (id: number) => make(id, 'deleted', true);

export const rename = (id: number, text: string) => {
  const title = text.trim();
  const task = all().find((one) => one.id === id);
  if (task && title !== '' && title !== task.title) make(id, 'title', title);
};

export const undo = () => {
  const target = undoable().at(-1);
  if (target) make(target.id, target.field, target.before, target.seq);
};
