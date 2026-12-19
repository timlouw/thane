import { action, computed, signal } from 'thane';
import { deleteTask, fetchTasks, renameTask, restoreTask, setDone } from '../api.js';

export type Task = { id: number; title: string; done: boolean };

type Change = {
  seq: number;
  kind: 'rename' | 'done' | 'delete' | 'restore';
  id: number;
  title: string;
  done: boolean;
  snapshot: Task;
  beforeTitle: string;
  beforeDone: boolean;
  label: string;
  undoOf: number;
  state: 'air' | 'ok' | 'declined';
  coverSeq: number;
  covered: boolean;
};

const base = signal<Task[] | null>(null);
const log = signal<Change[]>([]);
const airCount = signal(0);
const messageText = signal('');
const loadStatus = signal<'loading' | 'error' | 'ready'>('loading');
const loadError = signal('');
const draftMap = signal<Record<number, string>>({});

let nextSeq = 1;
let fetchCounter = 0;
let lastApplied = 0;

export const status = loadStatus;
export const errorText = loadError;
export const message = messageText;
export const saving = computed(() => (airCount() > 0 ? 'saving' : ''));
export const drafts = draftMap;

export const rows = computed(() => {
  let list: Task[] = base() ?? [];
  for (const change of log()) {
    if (change.state === 'declined' || change.covered) continue;
    if (change.kind === 'rename') {
      list = list.map((task) => (task.id === change.id ? { ...task, title: change.title } : task));
    } else if (change.kind === 'done') {
      list = list.map((task) => (task.id === change.id ? { ...task, done: change.done } : task));
    } else if (change.kind === 'delete') {
      list = list.filter((task) => task.id !== change.id);
    } else if (!list.some((task) => task.id === change.id)) {
      list = [...list, change.snapshot].sort((a, b) => a.id - b.id);
    }
  }
  return list;
});

export const doneCount = computed(() => rows().filter((task) => task.done).length);

const stack = computed(() => {
  const items: number[] = [];
  for (const change of log()) {
    if (change.state === 'declined') continue;
    if (change.undoOf === 0) {
      items.push(change.seq);
      if (items.length > 5) items.shift();
    } else {
      const at = items.indexOf(change.undoOf);
      if (at >= 0) items.splice(at, 1);
    }
  }
  return items;
});

export const undoCount = computed(() => stack().length);

function patch(seq: number, changes: Partial<Change>) {
  log(log().map((change) => (change.seq === seq ? { ...change, ...changes } : change)));
}

function applyFetched(s: number, list: Task[]) {
  if (s < lastApplied) return;
  lastApplied = s;
  base(list);
  loadStatus('ready');
  log(log().map((change) => (change.state === 'ok' && change.coverSeq <= s ? { ...change, covered: true } : change)));
}

function fetchFailed(s: number, text: string) {
  if (s < lastApplied) return;
  if (base() === null) {
    loadStatus('error');
    loadError(text);
  } else {
    messageText(`could not reload: ${text}`);
  }
}

const fetchRun = action(async (s: number) => {
  try {
    const list = await fetchTasks();
    applyFetched(s, list);
  } catch (error) {
    fetchFailed(s, (error as Error).message);
  }
});

export function load() {
  loadStatus('loading');
  fetchCounter += 1;
  fetchRun(fetchCounter);
}

function accepted(seq: number) {
  airCount(airCount() - 1);
  fetchCounter += 1;
  const s = fetchCounter;
  patch(seq, { state: 'ok', coverSeq: s });
  fetchRun(s);
}

function declined(seq: number, text: string) {
  airCount(airCount() - 1);
  const change = log().find((entry) => entry.seq === seq);
  patch(seq, { state: 'declined' });
  if (!change) return;
  const what =
    change.kind === 'rename'
      ? 'rename'
      : change.kind === 'done'
        ? change.done
          ? 'mark done'
          : 'mark not done'
        : change.kind === 'delete'
          ? 'delete'
          : 'restore';
  const text2 =
    change.kind === 'done'
      ? `could not mark "${change.label}" ${change.done ? 'done' : 'not done'}: ${text}`
      : `could not ${what} "${change.label}": ${text}`;
  messageText(text2);
}

function make(partial: Partial<Change> & { kind: Change['kind']; id: number }): Change {
  const blank: Task = { id: partial.id, title: '', done: false };
  return {
    seq: nextSeq++,
    title: '',
    done: false,
    snapshot: blank,
    beforeTitle: '',
    beforeDone: false,
    label: '',
    undoOf: 0,
    state: 'air',
    coverSeq: 0,
    covered: false,
    ...partial,
  };
}

function submit(change: Change) {
  messageText('');
  log([...log(), change]);
  airCount(airCount() + 1);
  save(change);
}

const save = action(async (change: Change) => {
  try {
    if (change.kind === 'rename') await renameTask(change.id, change.title);
    else if (change.kind === 'done') await setDone(change.id, change.done);
    else if (change.kind === 'delete') await deleteTask(change.id);
    else await restoreTask(change.id);
  } catch (error) {
    declined(change.seq, (error as Error).message);
    return;
  }
  accepted(change.seq);
});

function find(id: number): Task | undefined {
  return rows().find((task) => task.id === id);
}

export function toggle(id: number) {
  const task = find(id);
  if (!task) return;
  submit(
    make({ kind: 'done', id, done: !task.done, beforeDone: task.done, beforeTitle: task.title, label: task.title }),
  );
}

export function remove(id: number) {
  const task = find(id);
  if (!task) return;
  submit(make({ kind: 'delete', id, snapshot: task, label: task.title }));
  closeEdit(id);
}

export function openEdit(id: number) {
  const task = find(id);
  if (!task || drafts()[id] !== undefined) return;
  drafts({ ...drafts(), [id]: task.title });
}

export function setDraft(id: number, value: string) {
  drafts({ ...drafts(), [id]: value });
}

export function closeEdit(id: number) {
  const next = { ...drafts() };
  delete next[id];
  drafts(next);
}

export function saveEdit(id: number) {
  const value = drafts()[id];
  if (value === undefined) return;
  closeEdit(id);
  const title = value.trim();
  const task = find(id);
  if (!task || title === '' || title === task.title) return;
  submit(make({ kind: 'rename', id, title, beforeTitle: task.title, label: task.title }));
}

export function undo() {
  const top = stack()[stack().length - 1];
  if (top === undefined) return;
  const target = log().find((entry) => entry.seq === top);
  if (!target) return;
  const task = find(target.id);
  if (target.kind === 'rename') {
    submit(make({ kind: 'rename', id: target.id, title: target.beforeTitle, undoOf: top, label: task?.title ?? target.label }));
  } else if (target.kind === 'done') {
    submit(make({ kind: 'done', id: target.id, done: target.beforeDone, undoOf: top, label: task?.title ?? target.label }));
  } else {
    submit(make({ kind: 'restore', id: target.id, snapshot: target.snapshot, undoOf: top, label: target.snapshot.title }));
  }
}
