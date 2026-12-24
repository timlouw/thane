import { action, computed, signal } from 'thane';
import { deleteTask, fetchTasks, renameTask, restoreTask, setDone, type Task } from '../api.js';

type Edit = { field: 'title'; value: string } | { field: 'done' | 'deleted'; value: boolean };

/** One click that changes a task: a change, or an undo of one */
type Change = Edit & {
  /** when it was made, on `clock` */
  seq: number;
  id: number;
  /** what the field showed when it was made */
  before: string | boolean;
  /** the title the task showed when it was made */
  name: string;
  /** for an undo: the `seq` of the change it takes back */
  takesBack?: number;
  acceptedAt?: number;
  declinedAt?: number;
};

export type Row = Task;

const UNDO_LIMIT = 5;

/** Orders clicks, answers of saves and starts of reads */
let clock = 0;
/** Each task as the latest read that had it gave it: what a restored task shows until a read has it again */
const seen = new Map<number, { task: Task; upto: number }>();

export const tasks = computed(async () => {
  const upto = clock;
  const rows = await fetchTasks();
  for (const task of rows) seen.set(task.id, { task, upto });
  return { rows, upto };
});

const changes = signal<Change[]>([]);
export const message = signal('');

/**
 * What a field of a task shows: the latest choice that was not declined, as long as a change of the field is
 * not yet in what was read (`upto`); else what was read
 */
const shown = <T extends string | boolean>(
  log: Change[],
  id: number,
  field: Change['field'],
  read: T,
  upto: number,
): T => {
  const made = log.filter((c) => c.id === id && c.field === field && c.declinedAt === undefined);
  const unread = made.some((c) => c.acceptedAt === undefined || c.acceptedAt > upto);
  return unread ? (made[made.length - 1]!.value as T) : read;
};

export const rows = computed((): Row[] => {
  const loaded = tasks();
  if (!loaded) return [];
  const log = changes();
  const read = new Map(loaded.rows.map((task) => [task.id, task]));
  const ids = new Set([...read.keys(), ...log.map((c) => c.id)]);
  const result: Row[] = [];
  for (const id of [...ids].sort((a, b) => a - b)) {
    if (shown(log, id, 'deleted', !read.has(id), loaded.upto)) continue;
    const found = read.get(id);
    const base = found ? { task: found, upto: loaded.upto } : seen.get(id);
    if (!base) continue;
    result.push({
      id,
      title: shown(log, id, 'title', base.task.title, base.upto),
      done: shown(log, id, 'done', base.task.done, base.upto),
    });
  }
  return result;
});

export const doneCount = computed(() => rows().filter((row) => row.done).length);

/** The changes Undo can take back, oldest first: the clicks replayed as if the declined ones were never made */
const undoable = computed(() => {
  const stack: Change[] = [];
  for (const change of changes()) {
    if (change.declinedAt !== undefined) continue;
    if (change.takesBack === undefined) {
      stack.push(change);
      if (stack.length > UNDO_LIMIT) stack.shift();
    } else {
      const index = stack.findIndex((c) => c.seq === change.takesBack);
      if (index >= 0) stack.splice(index, 1);
    }
  }
  return stack;
});

export const undoCount = computed(() => undoable().length);
export const saving = computed(() =>
  changes().some((c) => c.acceptedAt === undefined && c.declinedAt === undefined),
);

const send = (change: Change): Promise<unknown> => {
  if (change.field === 'title') return renameTask(change.id, change.value);
  if (change.field === 'done') return setDone(change.id, change.value);
  return change.value ? deleteTask(change.id) : restoreTask(change.id);
};

const failure = (change: Change, reason: string) => {
  const name = `"${change.name}"`;
  if (change.field === 'title') return `could not rename ${name}: ${reason}`;
  if (change.field === 'done') return `could not mark ${name} ${change.value ? 'done' : 'not done'}: ${reason}`;
  return `could not ${change.value ? 'delete' : 'restore'} ${name}: ${reason}`;
};

const settle = (seq: number, outcome: { acceptedAt: number } | { declinedAt: number }) => {
  changes(changes().map((c) => (c.seq === seq ? { ...c, ...outcome } : c)));
};

const save = action(async (change: Change) => {
  try {
    await send(change);
  } catch (error) {
    settle(change.seq, { declinedAt: ++clock });
    message(failure(change, (error as Error).message));
    return;
  }
  settle(change.seq, { acceptedAt: ++clock });
  tasks.reload();
  try {
    await tasks.load();
  } catch (error) {
    message(`could not reload: ${(error as Error).message}`);
  }
});

const make = (change: Change) => {
  message('');
  changes([...changes(), change]);
  save(change);
};

const find = (id: number) => rows().find((row) => row.id === id);

export const toggle = (id: number) => {
  const row = find(id);
  if (!row) return;
  make({ seq: ++clock, id, field: 'done', value: !row.done, before: row.done, name: row.title });
};

export const remove = (id: number) => {
  const row = find(id);
  if (!row) return;
  make({ seq: ++clock, id, field: 'deleted', value: true, before: false, name: row.title });
};

export const rename = (id: number, typed: string) => {
  const row = find(id);
  const title = typed.trim();
  if (!row || !title || title === row.title) return;
  make({ seq: ++clock, id, field: 'title', value: title, before: row.title, name: row.title });
};

/**
 * What the field showed before a change, had the declined changes never been made: a change made over one that
 * was declined later goes back to what that one was made over
 */
const beforeOf = (target: Change) => {
  const earlier = changes().filter((c) => c.id === target.id && c.field === target.field && c.seq < target.seq);
  let from = target;
  for (const change of earlier.reverse()) {
    if (change.declinedAt === undefined) break;
    if (change.declinedAt > from.seq) from = change;
  }
  return from.before;
};

export const undo = () => {
  const target = undoable()[undoCount() - 1];
  if (!target) return;
  const { id, field, seq: takesBack } = target;
  const row = find(id);
  // A deleted task has no row: its title is the latest choice over what was last read
  const last = seen.get(id);
  const name = row?.title ?? shown(changes(), id, 'title', last?.task.title ?? target.name, last?.upto ?? 0);
  const common = { seq: ++clock, id, name, takesBack };
  if (field === 'deleted') make({ ...common, field, value: false, before: true });
  else if (field === 'done') make({ ...common, field, value: beforeOf(target) as boolean, before: row?.done ?? false });
  else make({ ...common, field, value: beforeOf(target) as string, before: name });
};
