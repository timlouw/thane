import { action, computed, signal } from 'thane';
import { deleteTask, fetchTasks, renameTask, restoreTask, setDone } from '../api.js';

export type Task = { id: number; title: string; done: boolean };
type Kind = 'rename' | 'done' | 'delete' | 'restore';
type Change = {
  seq: number;
  kind: Kind;
  id: number;
  value: string | boolean;
  row: Task | null;
  name: string;
  accepted: number; // 0 while in the air
};
type Entry = { seq: number; undoOf: number; kind: Kind; id: number; before: string | boolean | Task };

const base = signal<Task[]>([]);
const status = signal<'loading' | 'error' | 'ready'>('loading');
const loadError = signal('');
const changes = signal<Change[]>([]);
const log = signal<Entry[]>([]);
export const message = signal('');
export const drafts = signal<Record<number, string>>({});

let clock = 0;
let applied = 0;

function applyChange(rows: Task[], c: Change): Task[] {
  if (c.kind === 'done') return rows.map((r) => (r.id === c.id ? { ...r, done: c.value as boolean } : r));
  if (c.kind === 'rename') return rows.map((r) => (r.id === c.id ? { ...r, title: c.value as string } : r));
  if (c.kind === 'delete') return rows.filter((r) => r.id !== c.id);
  if (rows.some((r) => r.id === c.id) || c.row === null) return rows;
  return [...rows, c.row].sort((a, b) => a.id - b.id);
}

export const rows = computed(() => changes().reduce(applyChange, base()));
export const doneCount = computed(() => rows().filter((r) => r.done).length);
export const saving = computed(() => changes().some((c) => c.accepted === 0));
export const loadStatus = computed(() => status());
export const loadMessage = computed(() => loadError());

const stack = computed(() => {
  const list: Entry[] = [];
  for (const e of log()) {
    if (e.undoOf === 0) {
      list.push(e);
      if (list.length > 5) list.shift();
    } else {
      const at = list.findIndex((x) => x.seq === e.undoOf);
      if (at >= 0) list.splice(at, 1);
    }
  }
  return list;
});
export const undoCount = computed(() => stack().length);

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function describe(c: Change, m: string): string {
  if (c.kind === 'rename') return `could not rename "${c.name}": ${m}`;
  if (c.kind === 'done') return `could not mark "${c.name}" ${c.value ? 'done' : 'not done'}: ${m}`;
  if (c.kind === 'delete') return `could not delete "${c.name}": ${m}`;
  return `could not restore "${c.name}": ${m}`;
}

function begin(kind: Kind, id: number, value: string | boolean, row: Task | null, before: string | boolean | Task, undoOf: number): Change {
  const shown = rows().find((r) => r.id === id);
  const seq = ++clock;
  const change: Change = { seq, kind, id, value, row, name: shown ? shown.title : (row?.title ?? ''), accepted: 0 };
  message('');
  changes([...changes(), change]);
  log([...log(), { seq, undoOf, kind, id, before }]);
  return change;
}

function accept(seq: number) {
  const at = ++clock;
  changes(changes().map((c) => (c.seq === seq ? { ...c, accepted: at } : c)));
}

function decline(c: Change, m: string) {
  changes(changes().filter((x) => x.seq !== c.seq));
  log(log().filter((e) => e.seq !== c.seq));
  message(describe(c, m));
}

function landed(at: number, list: Task[]) {
  if (at < applied) return;
  applied = at;
  base(list);
  status('ready');
  loadError('');
  changes(changes().filter((c) => c.accepted === 0 || c.accepted > at));
}

function loadFailed(followUp: boolean, m: string) {
  if (followUp) message(`could not reload: ${m}`);
  else {
    status('error');
    loadError(m);
  }
}

export const load = action(async (followUp: boolean) => {
  const at = ++clock;
  if (!followUp) status('loading');
  try {
    const list = await fetchTasks();
    landed(at, list);
  } catch (e) {
    loadFailed(followUp, errorText(e));
  }
});

const save = action(async (c: Change) => {
  try {
    if (c.kind === 'rename') await renameTask(c.id, c.value as string);
    else if (c.kind === 'done') await setDone(c.id, c.value as boolean);
    else if (c.kind === 'delete') await deleteTask(c.id);
    else await restoreTask(c.id);
  } catch (e) {
    decline(c, errorText(e));
    return;
  }
  accept(c.seq);
  load(true);
});

export function toggle(id: number) {
  const row = rows().find((r) => r.id === id);
  if (!row) return;
  save(begin('done', id, !row.done, null, row.done, 0));
}

export function remove(id: number) {
  const row = rows().find((r) => r.id === id);
  if (!row) return;
  save(begin('delete', id, true, row, row, 0));
}

export function edit(id: number) {
  const row = rows().find((r) => r.id === id);
  if (row && drafts()[id] === undefined) drafts({ ...drafts(), [id]: row.title });
}

export function typeDraft(id: number, text: string) {
  drafts({ ...drafts(), [id]: text });
}

export function cancel(id: number) {
  const next = { ...drafts() };
  delete next[id];
  drafts(next);
}

export function commit(id: number) {
  const title = (drafts()[id] ?? '').trim();
  const row = rows().find((r) => r.id === id);
  cancel(id);
  if (!row || title === '' || title === row.title) return;
  save(begin('rename', id, title, null, row.title, 0));
}

export function undo() {
  const top = stack().at(-1);
  if (!top) return;
  if (top.kind === 'done') save(begin('done', top.id, top.before as boolean, null, top.before, top.seq));
  else if (top.kind === 'rename') save(begin('rename', top.id, top.before as string, null, top.before, top.seq));
  else save(begin('restore', top.id, true, top.before as Task, top.before, top.seq));
}
