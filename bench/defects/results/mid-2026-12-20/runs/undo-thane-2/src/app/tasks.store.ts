import { computed, signal } from 'thane';
import { deleteTask, fetchTasks, renameTask, restoreTask, setDone, type Task } from '../api.js';

type Kind = 'rename' | 'done' | 'delete' | 'restore';
type Change = {
  seq: number;
  kind: Kind;
  id: number;
  title: string; // the value of a rename
  done: boolean; // the value of a done
  shown: string; // the title the task showed before the change
  accepted: boolean;
  acceptedAt: number;
  undoOf: number; // seq of the change an undo takes back, 0 for a change
  back: { kind: Kind; title: string; done: boolean };
};
type LogEntry = { seq: number; undoOf: number };

export const state = signal<'loading' | 'error' | 'ready'>('loading');
export const loadError = signal('');
export const message = signal('');
export const airCount = signal(0);
export const editing = signal<Record<number, string>>({});
const base = signal<Task[]>([]);
const known = signal<Task[]>([]);
const changes = signal<Change[]>([]);
const log = signal<LogEntry[]>([]);

const originals = new Map<number, Change>();
let seqNo = 0;
let issued = 0;
let applied = 0;

type Row = { id: number; title: string; done: boolean; deleted: boolean };

const everyone = computed(() => {
  const inBase = new Set(base().map((task) => task.id));
  const rows = new Map<number, Row>();
  for (const task of known()) rows.set(task.id, { ...task, deleted: !inBase.has(task.id) });
  for (const task of base()) rows.set(task.id, { ...task, deleted: false });
  for (const change of changes()) {
    const row = rows.get(change.id);
    if (!row) continue;
    if (change.kind === 'rename') row.title = change.title;
    else if (change.kind === 'done') row.done = change.done;
    else row.deleted = change.kind === 'delete';
  }
  return rows;
});

export const shown = computed(() =>
  [...everyone().values()].filter((row) => !row.deleted).sort((a, b) => a.id - b.id),
);
export const doneCount = computed(() => shown().filter((row) => row.done).length);

const stack = computed(() => {
  const items: number[] = [];
  for (const entry of log()) {
    if (entry.undoOf === 0) {
      items.push(entry.seq);
      if (items.length > 5) items.shift();
    } else {
      const at = items.indexOf(entry.undoOf);
      if (at >= 0) items.splice(at, 1);
    }
  }
  return items;
});
export const undoCount = computed(() => stack().length);

function setState(next: 'loading' | 'error' | 'ready', error: string) {
  state(next);
  loadError(error);
}

function gotTasks(n: number, tasks: Task[]) {
  if (n <= applied) return;
  applied = n;
  base(tasks);
  known(tasks.concat(known().filter((old) => !tasks.some((task) => task.id === old.id))));
  changes(changes().filter((change) => !(change.accepted && change.acceptedAt < n)));
  if (state() !== 'ready') setState('ready', '');
}

function failedTasks(error: Error, first: boolean) {
  if (first) setState('error', error.message);
  else message(`could not reload: ${error.message}`);
}

function later(run: () => void) {
  queueMicrotask(run);
}

function read(first: boolean) {
  const n = ++issued;
  fetchTasks().then(
    (tasks) => later(() => gotTasks(n, tasks)),
    (error: Error) => later(() => failedTasks(error, first)),
  );
}

export function load() {
  setState('loading', '');
  read(true);
}

function wording(change: Change): string {
  if (change.kind === 'rename') return 'rename';
  if (change.kind === 'delete') return 'delete';
  if (change.kind === 'restore') return 'restore';
  return change.done ? 'mark done' : 'mark not done';
}

function accepted(change: Change) {
  airCount(airCount() - 1);
  change.accepted = true;
  change.acceptedAt = issued;
  changes(changes().slice());
  read(false);
}

function declined(change: Change, error: Error) {
  airCount(airCount() - 1);
  changes(changes().filter((other) => other !== change));
  log(log().filter((entry) => entry.seq !== change.seq));
  message(`could not ${wording(change)} "${change.shown}": ${error.message}`);
}

function send(change: Change) {
  let promise: Promise<unknown>;
  if (change.kind === 'rename') promise = renameTask(change.id, change.title);
  else if (change.kind === 'done') promise = setDone(change.id, change.done);
  else if (change.kind === 'delete') promise = deleteTask(change.id);
  else promise = restoreTask(change.id);
  airCount(airCount() + 1);
  promise.then(
    () => later(() => accepted(change)),
    (error: Error) => later(() => declined(change, error)),
  );
}

function make(kind: Kind, id: number, title: string, done: boolean, undoOf: number): Change | undefined {
  const row = everyone().get(id);
  if (!row) return undefined;
  const change: Change = {
    seq: ++seqNo,
    kind,
    id,
    title,
    done,
    shown: row.title,
    accepted: false,
    acceptedAt: 0,
    undoOf,
    back: { kind: 'rename', title: row.title, done: row.done },
  };
  if (kind === 'rename') change.back = { kind: 'rename', title: row.title, done: row.done };
  else if (kind === 'done') change.back = { kind: 'done', title: row.title, done: row.done };
  else change.back = { kind: kind === 'delete' ? 'restore' : 'delete', title: row.title, done: row.done };
  message('');
  originals.set(change.seq, change);
  changes(changes().concat(change));
  log(log().concat({ seq: change.seq, undoOf }));
  send(change);
  return change;
}

export function toggle(id: number) {
  const row = everyone().get(id);
  if (row) make('done', id, '', !row.done, 0);
}

export function remove(id: number) {
  make('delete', id, '', false, 0);
}

export function rename(id: number, title: string) {
  make('rename', id, title, false, 0);
}

export function undo() {
  const top = stack()[stack().length - 1];
  const original = top === undefined ? undefined : originals.get(top);
  if (!original) return;
  const back = original.back;
  make(back.kind, original.id, back.title, back.done, original.seq);
}

export function edit(id: number) {
  const row = everyone().get(id);
  if (row) editing({ ...editing(), [id]: row.title });
}
export function draft(id: number, text: string) {
  editing({ ...editing(), [id]: text });
}
export function cancel(id: number) {
  const next = { ...editing() };
  delete next[id];
  editing(next);
}
export function save(id: number) {
  const text = (editing()[id] ?? '').trim();
  cancel(id);
  const row = everyone().get(id);
  if (row && text !== '' && text !== row.title) rename(id, text);
}
