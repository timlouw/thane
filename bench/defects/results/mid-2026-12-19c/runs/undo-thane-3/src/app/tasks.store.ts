import { action, computed, signal } from 'thane';
import { deleteTask, fetchTasks, renameTask, restoreTask, setDone, type Task } from '../api.js';

type Kind = 'rename' | 'done' | 'delete' | 'restore';
type Change = { seq: number; id: number; kind: Kind; title: string; done: boolean; state: 'saving' | 'saved'; token: number; titleBefore: string };
type Entry = { seq: number; id: number; isUndo: boolean; target: number; declined: boolean; kind: Kind; beforeTitle: string; beforeDone: boolean };
export type Row = { id: number; title: string; done: boolean; present: boolean };

const server = signal<Task[]>([]);
const known = signal<Record<number, Task>>({});
const changes = signal<Change[]>([]);
const log = signal<Entry[]>([]);
const inflight = signal(0);
const messageText = signal('');
const loadStatus = signal<'loading' | 'error' | 'ready'>('loading');
const loadError = signal('');
export const drafts = signal<Record<number, string>>({});

export const message = messageText;
export const status = loadStatus;
export const statusError = loadError;
export const saving = computed(() => inflight() > 0);

let seqCounter = 0;
let tokenCounter = 0;
let lastApplied = 0;

export const all = computed((): Row[] => {
  const srv = new Map(server().map((t) => [t.id, t]));
  const kn = known();
  const ids = Object.keys(kn).map(Number).sort((a, b) => a - b);
  const active = changes();
  return ids.map((id) => {
    const base = srv.get(id) ?? kn[id]!;
    const row: Row = { id, title: base.title, done: base.done, present: srv.has(id) };
    for (const c of active) {
      if (c.id !== id) continue;
      if (c.kind === 'rename') row.title = c.title;
      else if (c.kind === 'done') row.done = c.done;
      else if (c.kind === 'delete') row.present = false;
      else row.present = true;
    }
    return row;
  });
});
export const rows = computed(() => all().filter((r) => r.present));
export const doneCount = computed(() => rows().filter((r) => r.done).length);

const stack = computed(() => {
  const s: number[] = [];
  for (const e of log()) {
    if (e.declined) continue;
    if (!e.isUndo) {
      s.push(e.seq);
      if (s.length > 5) s.shift();
    } else {
      const i = s.indexOf(e.target);
      if (i >= 0) s.splice(i, 1);
    }
  }
  return s;
});
export const undoCount = computed(() => stack().length);

const remember = (list: Task[]) => {
  const next = { ...known() };
  for (const t of list) next[t.id] = t;
  known(next);
};

export const load = action(async () => {
  loadStatus('loading');
  try {
    const list = await fetchTasks();
    server(list);
    remember(list);
    loadStatus('ready');
  } catch (e) {
    loadError((e as Error).message);
    loadStatus('error');
  }
});

const reload = action(async (token: number) => {
  try {
    const list = await fetchTasks();
    if (token <= lastApplied) return;
    lastApplied = token;
    server(list);
    remember(list);
    changes(changes().filter((c) => !(c.state === 'saved' && c.token <= token)));
  } catch (e) {
    if (token > lastApplied) messageText(`could not reload: ${(e as Error).message}`);
  }
});

const verbs = (c: Change) =>
  c.kind === 'rename' ? 'rename' : c.kind === 'done' ? (c.done ? 'mark' : 'mark') : c.kind === 'delete' ? 'delete' : 'restore';

const describe = (c: Change) =>
  c.kind === 'done' ? `mark "${c.titleBefore}" ${c.done ? 'done' : 'not done'}` : `${verbs(c)} "${c.titleBefore}"`;

const save = action(async (c: Change) => {
  inflight(inflight() + 1);
  try {
    if (c.kind === 'rename') await renameTask(c.id, c.title);
    else if (c.kind === 'done') await setDone(c.id, c.done);
    else if (c.kind === 'delete') await deleteTask(c.id);
    else await restoreTask(c.id);
    const token = ++tokenCounter;
    changes(changes().map((x) => (x.seq === c.seq ? { ...x, state: 'saved' as const, token } : x)));
    inflight(inflight() - 1);
    void reload(token);
  } catch (e) {
    changes(changes().filter((x) => x.seq !== c.seq));
    log(log().map((x) => (x.seq === c.seq ? { ...x, declined: true } : x)));
    inflight(inflight() - 1);
    messageText(`could not ${describe(c)}: ${(e as Error).message}`);
  }
});

const make = (kind: Kind, id: number, title: string, done: boolean, isUndo: boolean, target: number) => {
  const cur = all().find((r) => r.id === id);
  if (!cur) return;
  const seq = ++seqCounter;
  const c: Change = { seq, id, kind, title, done, state: 'saving', token: 0, titleBefore: cur.title };
  messageText('');
  changes([...changes(), c]);
  log([...log(), { seq, id, isUndo, target, declined: false, kind, beforeTitle: cur.title, beforeDone: cur.done }]);
  void save(c);
};

export const toggle = (id: number, done: boolean) => make('done', id, '', done, false, 0);
export const remove = (id: number) => make('delete', id, '', false, false, 0);
export const rename = (id: number, title: string) => make('rename', id, title, false, false, 0);

export const undo = () => {
  const s = stack();
  const seq = s[s.length - 1];
  if (seq === undefined) return;
  const e = log().find((x) => x.seq === seq)!;
  if (e.kind === 'rename') make('rename', e.id, e.beforeTitle, false, true, seq);
  else if (e.kind === 'done') make('done', e.id, '', e.beforeDone, true, seq);
  else if (e.kind === 'delete') make('restore', e.id, '', false, true, seq);
};

export const openEditor = (id: number) => {
  const cur = all().find((r) => r.id === id);
  if (cur) drafts({ ...drafts(), [id]: cur.title });
};
export const setDraft = (id: number, text: string) => drafts({ ...drafts(), [id]: text });
export const closeEditor = (id: number) => {
  const next = { ...drafts() };
  delete next[id];
  drafts(next);
};
export const saveEditor = (id: number) => {
  const text = (drafts()[id] ?? '').trim();
  closeEditor(id);
  const cur = all().find((r) => r.id === id);
  if (!cur || text === '' || text === cur.title) return;
  rename(id, text);
};
