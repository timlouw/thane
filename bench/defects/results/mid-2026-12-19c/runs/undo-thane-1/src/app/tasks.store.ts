import { action, computed, signal } from 'thane';
import { deleteTask, fetchTasks, renameTask, restoreTask, setDone } from '../api.js';

export type Task = { id: number; title: string; done: boolean };

type Entry = {
  id: number;
  undoOf: number | null; // history id this undo took back
  kind: 'rename' | 'done' | 'delete' | 'restore';
  taskId: number;
  value: string | boolean;
  snapshot: Task; // the task as shown just before the change
  declined: boolean;
  settled: boolean;
  fetchSeq: number | null;
};

const MAX_UNDO = 5;

const base = signal<Task[]>([]);
export const status = signal<'loading' | 'error' | 'ready'>('loading');
export const loadError = signal('');
export const message = signal('');
const history = signal<Entry[]>([]);
const inAir = signal(0);
export const saving = computed(() => (inAir() > 0 ? 'saving' : ''));

let nextEntry = 1;
let nextSeq = 1;
let appliedSeq = 0;

const apply = (tasks: Task[], entries: Entry[]): Task[] => {
  let list = tasks.map((task) => ({ ...task }));
  for (const entry of entries) {
    if (entry.declined || entry.settled) continue;
    const found = list.find((task) => task.id === entry.taskId);
    if (entry.kind === 'delete') {
      list = list.filter((task) => task.id !== entry.taskId);
    } else if (entry.kind === 'restore') {
      if (!found) list = [...list, { ...entry.snapshot }].sort((a, b) => a.id - b.id);
    } else if (found) {
      if (entry.kind === 'rename') found.title = entry.value as string;
      else found.done = entry.value as boolean;
    }
  }
  return list;
};

export const shown = computed(() => apply(base(), history()));
export const doneCount = computed(() => shown().filter((task) => task.done).length);
export const total = computed(() => shown().length);

const stack = computed(() => {
  let ids: number[] = [];
  for (const entry of history()) {
    if (entry.declined) continue;
    if (entry.undoOf === null) {
      ids.push(entry.id);
      if (ids.length > MAX_UNDO) ids = ids.slice(1);
    } else {
      ids = ids.filter((id) => id !== entry.undoOf);
    }
  }
  return ids;
});
export const undoCount = computed(() => stack().length);

const patch = (id: number, change: Partial<Entry>) =>
  history(history().map((entry) => (entry.id === id ? { ...entry, ...change } : entry)));

const verb = (entry: Entry): string => {
  if (entry.kind === 'rename') return 'rename';
  if (entry.kind === 'delete') return 'delete';
  if (entry.kind === 'restore') return 'restore';
  return entry.value ? 'mark done' : 'mark not done';
};

const reload = action(async (seq: number, initial: boolean) => {
  try {
    const tasks = await fetchTasks();
    if (seq < appliedSeq) return;
    appliedSeq = seq;
    base(tasks);
    history(history().map((entry) => (entry.fetchSeq !== null && entry.fetchSeq <= seq ? { ...entry, settled: true } : entry)));
    status('ready');
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    if (initial) {
      loadError(text);
      status('error');
    } else {
      message(`could not reload: ${text}`);
    }
  }
});

export const load = () => {
  status('loading');
  return reload(nextSeq++, true);
};

const save = action(async (entry: Entry) => {
  inAir(inAir() + 1);
  try {
    if (entry.kind === 'rename') await renameTask(entry.taskId, entry.value as string);
    else if (entry.kind === 'done') await setDone(entry.taskId, entry.value as boolean);
    else if (entry.kind === 'delete') await deleteTask(entry.taskId);
    else await restoreTask(entry.taskId);
  } catch (error) {
    inAir(inAir() - 1);
    patch(entry.id, { declined: true });
    message(`could not ${verb(entry)} "${entry.snapshot.title}": ${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  inAir(inAir() - 1);
  const seq = nextSeq++;
  patch(entry.id, { fetchSeq: seq });
  try {
    await reload(seq, false);
  } catch {
    // reload never rejects
  }
});

const submit = (partial: Omit<Entry, 'id' | 'declined' | 'settled' | 'fetchSeq'>) => {
  const entry: Entry = { ...partial, id: nextEntry++, declined: false, settled: false, fetchSeq: null };
  message('');
  history([...history(), entry]);
  save(entry);
};

const current = (id: number): Task | undefined => shown().find((task) => task.id === id);

export const toggle = (id: number, done: boolean) => {
  const task = current(id);
  if (task) submit({ undoOf: null, kind: 'done', taskId: id, value: done, snapshot: task });
};

export const remove = (id: number) => {
  const task = current(id);
  if (task) submit({ undoOf: null, kind: 'delete', taskId: id, value: true, snapshot: task });
};

export const rename = (id: number, title: string) => {
  const task = current(id);
  if (task && title !== '' && title !== task.title) submit({ undoOf: null, kind: 'rename', taskId: id, value: title, snapshot: task });
};

export const undo = () => {
  const ids = stack();
  if (ids.length === 0) return;
  const target = history().find((entry) => entry.id === ids[ids.length - 1]);
  if (!target) return;
  const now = current(target.taskId) ?? target.snapshot;
  if (target.kind === 'rename') {
    submit({ undoOf: target.id, kind: 'rename', taskId: target.taskId, value: target.snapshot.title, snapshot: now });
  } else if (target.kind === 'done') {
    submit({ undoOf: target.id, kind: 'done', taskId: target.taskId, value: target.snapshot.done, snapshot: now });
  } else {
    submit({ undoOf: target.id, kind: 'restore', taskId: target.taskId, value: true, snapshot: target.snapshot });
  }
};

// editors
export const drafts = signal<Record<number, string>>({});
export const openEditor = (id: number) => {
  const task = current(id);
  if (task) drafts({ ...drafts(), [id]: task.title });
};
export const setDraft = (id: number, text: string) => drafts({ ...drafts(), [id]: text });
export const closeEditor = (id: number) => {
  const next = { ...drafts() };
  delete next[id];
  drafts(next);
};
export const saveEditor = (id: number) => {
  const text = drafts()[id];
  closeEditor(id);
  if (text !== undefined) rename(id, text.trim());
};

load();
