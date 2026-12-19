import { action, batch, computed, signal } from 'thane';
import { deleteTask, fetchTasks, renameTask, restoreTask, setDone } from '../api.js';

export type Row = { id: number; title: string; done: boolean };

type Kind = 'rename' | 'done' | 'delete' | 'restore';
type Entry = {
  seq: number;
  kind: Kind;
  id: number;
  title: string;
  done: boolean;
  name: string;
  before: Row;
  undoOf: number;
  status: 'pending' | 'accepted' | 'declined';
  covered: boolean;
};

const base = signal<Row[]>([]);
const loadState = signal<'loading' | 'error' | 'ready'>('loading');
const loadError = signal('');
const log = signal<Entry[]>([]);
const inflight = signal(0);
export const message = signal('');

let nextSeq = 1;
let fetchSeq = 0;
let appliedFetch = 0;

export const status = computed(() => loadState());
export const errorText = computed(() => loadError());
export const saving = computed(() => (inflight() > 0 ? 'saving' : ''));

type Work = { id: number; title: string; done: boolean; deleted: boolean };

export const rows = computed<Row[]>(() => {
  const work = new Map<number, Work>();
  for (const task of base()) work.set(task.id, { ...task, deleted: false });
  for (const entry of log()) {
    if (entry.status === 'declined' || entry.covered) continue;
    const current = work.get(entry.id);
    if (entry.kind === 'rename') {
      if (current) current.title = entry.title;
    } else if (entry.kind === 'done') {
      if (current) current.done = entry.done;
    } else if (entry.kind === 'delete') {
      if (current) current.deleted = true;
    } else if (current) {
      current.deleted = false;
    } else {
      work.set(entry.id, { ...entry.before, deleted: false });
    }
  }
  return [...work.values()]
    .filter((item) => !item.deleted)
    .sort((a, b) => a.id - b.id)
    .map((item) => ({ id: item.id, title: item.title, done: item.done }));
});

export const doneCount = computed(() => rows().filter((row) => row.done).length);

const stack = computed<number[]>(() => {
  let items: number[] = [];
  for (const entry of log()) {
    if (entry.status === 'declined') continue;
    if (entry.undoOf === 0) {
      items = [...items, entry.seq];
      if (items.length > 5) items = items.slice(1);
    } else {
      items = items.filter((seq) => seq !== entry.undoOf);
    }
  }
  return items;
});

export const undoCount = computed(() => stack().length);

const verb = (entry: Entry): string => {
  if (entry.kind === 'rename') return `rename "${entry.name}"`;
  if (entry.kind === 'done') return `mark "${entry.name}" ${entry.done ? 'done' : 'not done'}`;
  if (entry.kind === 'delete') return `delete "${entry.name}"`;
  return `restore "${entry.name}"`;
};

const patch = (seq: number, change: Partial<Entry>) => {
  log(log().map((entry) => (entry.seq === seq ? { ...entry, ...change } : entry)));
};

const applyAccepted = (entry: Entry) => {
  batch(() => {
    inflight(inflight() - 1);
    patch(entry.seq, { status: 'accepted' });
  });
  reload();
};

const applyDeclined = (entry: Entry, text: string) => {
  batch(() => {
    inflight(inflight() - 1);
    patch(entry.seq, { status: 'declined' });
    message(`could not ${verb(entry)}: ${text}`);
  });
};

const applyRead = (id: number, covered: number[], list: Row[]) => {
  if (id < appliedFetch) return;
  appliedFetch = id;
  batch(() => {
    base(list);
    loadState('ready');
    log(log().map((entry) => (covered.includes(entry.seq) ? { ...entry, covered: true } : entry)));
  });
};

const applyReadFailed = (text: string) => {
  message(`could not reload: ${text}`);
};

const applyFirstFailed = (id: number, text: string) => {
  if (id < appliedFetch) return;
  batch(() => {
    loadState('error');
    loadError(text);
  });
};

const reload = action(async () => {
  const id = ++fetchSeq;
  const covered = log()
    .filter((entry) => entry.status === 'accepted' && !entry.covered)
    .map((entry) => entry.seq);
  try {
    const list = await fetchTasks();
    applyRead(id, covered, list);
  } catch (error) {
    applyReadFailed((error as Error).message);
  }
});

export const load = action(async () => {
  const id = ++fetchSeq;
  batch(() => {
    loadState('loading');
    loadError('');
  });
  try {
    const list = await fetchTasks();
    applyRead(id, [], list);
  } catch (error) {
    applyFirstFailed(id, (error as Error).message);
  }
});

const send = action(async (entry: Entry) => {
  try {
    if (entry.kind === 'rename') await renameTask(entry.id, entry.title);
    else if (entry.kind === 'done') await setDone(entry.id, entry.done);
    else if (entry.kind === 'delete') await deleteTask(entry.id);
    else await restoreTask(entry.id);
  } catch (error) {
    applyDeclined(entry, (error as Error).message);
    return;
  }
  applyAccepted(entry);
});

const make = (kind: Kind, row: Row, title: string, done: boolean, undoOf: number) => {
  const entry: Entry = {
    seq: nextSeq++,
    kind,
    id: row.id,
    title,
    done,
    name: row.title,
    before: row,
    undoOf,
    status: 'pending',
    covered: false,
  };
  batch(() => {
    message('');
    inflight(inflight() + 1);
    log([...log(), entry]);
  });
  send(entry);
};

const find = (id: number) => rows().find((row) => row.id === id);

export const toggle = (id: number) => {
  const row = find(id);
  if (row) make('done', row, row.title, !row.done, 0);
};

export const remove = (id: number) => {
  const row = find(id);
  if (row) make('delete', row, row.title, row.done, 0);
};

export const rename = (id: number, text: string) => {
  const row = find(id);
  const title = text.trim();
  if (row && title !== '' && title !== row.title) make('rename', row, title, row.done, 0);
};

export const undo = () => {
  const top = stack().at(-1);
  if (top === undefined) return;
  const target = log().find((entry) => entry.seq === top);
  if (!target) return;
  const shown = find(target.id) ?? target.before;
  if (target.kind === 'rename') make('rename', shown, target.before.title, shown.done, target.seq);
  else if (target.kind === 'done') make('done', shown, shown.title, target.before.done, target.seq);
  else if (target.kind === 'delete') make('restore', target.before, target.before.title, target.before.done, target.seq);
};

// editors
export const editing = signal<number[]>([]);
const drafts = new Map<number, ReturnType<typeof signal<string>>>();

export const draftFor = (id: number) => {
  let draft = drafts.get(id);
  if (!draft) {
    draft = signal('');
    drafts.set(id, draft);
  }
  return draft;
};

export const openEditor = (id: number) => {
  const row = find(id);
  batch(() => {
    draftFor(id)(row ? row.title : '');
    if (!editing().includes(id)) editing([...editing(), id]);
  });
};

export const closeEditor = (id: number) => editing(editing().filter((item) => item !== id));

export const saveEditor = (id: number) => {
  const text = draftFor(id)();
  closeEditor(id);
  rename(id, text);
};
