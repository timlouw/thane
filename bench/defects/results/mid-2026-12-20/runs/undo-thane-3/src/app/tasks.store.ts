import { computed, signal } from 'thane';
import { deleteTask, fetchTasks, renameTask, restoreTask, setDone } from '../api.js';

export type Task = { id: number; title: string; done: boolean };

type Change = {
  seq: number;
  kind: 'rename' | 'done' | 'delete' | 'restore';
  id: number;
  name: string;
  title: string;
  done: boolean;
  snapshot: Task;
  prevTitle: string;
  prevDone: boolean;
  undoes: number;
  status: 'flight' | 'acked' | 'declined';
  ackTick: number;
  settled: boolean;
};

const base = signal<Task[] | undefined>(undefined);
const loadError = signal('');
const changes = signal<Change[]>([]);
export const message = signal('');
export const editingId = signal(0);
export const draft = signal('');

let seqCounter = 0;
let tick = 0;
let fetchCounter = 0;

export const rows = computed(() => {
  let list = (base() ?? []).map((task) => ({ ...task }));
  for (const c of changes()) {
    if (c.status === 'declined' || c.settled) continue;
    if (c.kind === 'delete') {
      list = list.filter((task) => task.id !== c.id);
    } else if (c.kind === 'restore') {
      if (!list.some((task) => task.id === c.id)) {
        list.push({ ...c.snapshot });
        list.sort((a, b) => a.id - b.id);
      }
    } else {
      const row = list.find((task) => task.id === c.id);
      if (row) {
        if (c.kind === 'rename') row.title = c.title;
        else row.done = c.done;
      }
    }
  }
  return list;
});

export const doneCount = computed(() => rows().filter((task) => task.done).length);
export const view = computed(() => (base() !== undefined ? 'list' : loadError() ? 'error' : 'loading'));
export const errorText = computed(() => loadError());
export const saving = computed(() => (changes().some((c) => c.status === 'flight') ? 'saving' : ''));

const stack = computed(() => {
  const out: number[] = [];
  for (const c of changes()) {
    if (c.status === 'declined') continue;
    if (c.undoes === 0) {
      out.push(c.seq);
      if (out.length > 5) out.shift();
    } else {
      const at = out.indexOf(c.undoes);
      if (at >= 0) out.splice(at, 1);
    }
  }
  return out;
});
export const undoCount = computed(() => stack().length);

function patch(seq: number, fields: Partial<Change>) {
  changes(changes().map((c) => (c.seq === seq ? { ...c, ...fields } : c)));
}

const bus = new EventTarget();
function post(name: string, detail: unknown) {
  bus.dispatchEvent(new CustomEvent(name, { detail }));
}

type Loaded = { mine: number; startTick: number; list: Task[] };
type Failed = { mine: number; text: string };
type Declined = { seq: number; text: string };

bus.addEventListener('loaded', (e) => {
  const { mine, startTick, list } = (e as CustomEvent<Loaded>).detail;
  if (mine !== fetchCounter) return;
  base(list);
  loadError('');
  changes(changes().map((c) => (c.status === 'acked' && c.ackTick <= startTick ? { ...c, settled: true } : c)));
});
bus.addEventListener('loadfailed', (e) => {
  const { mine, text } = (e as CustomEvent<Failed>).detail;
  if (mine !== fetchCounter) return;
  if (base() === undefined) loadError(text);
  else message(`could not reload: ${text}`);
});
bus.addEventListener('acked', (e) => {
  patch((e as CustomEvent<number>).detail, { status: 'acked', ackTick: ++tick });
  load();
});
bus.addEventListener('declined', (e) => {
  const { seq, text } = (e as CustomEvent<Declined>).detail;
  const c = changes().find((x) => x.seq === seq);
  if (!c) return;
  patch(seq, { status: 'declined' });
  const what = c.kind === 'done' ? `mark "${c.name}" ${c.done ? 'done' : 'not done'}` : `${c.kind === 'rename' ? 'rename' : c.kind} "${c.name}"`;
  message(`could not ${what}: ${text}`);
});

export function load() {
  const mine = ++fetchCounter;
  const startTick = tick;
  if (base() === undefined) loadError('');
  fetchTasks().then(
    (list) => post('loaded', { mine, startTick, list }),
    (error: Error) => post('loadfailed', { mine, text: error.message }),
  );
}

function send(c: Change) {
  const call =
    c.kind === 'rename'
      ? renameTask(c.id, c.title)
      : c.kind === 'done'
        ? setDone(c.id, c.done)
        : c.kind === 'delete'
          ? deleteTask(c.id)
          : restoreTask(c.id);
  call.then(
    () => post('acked', c.seq),
    (error: Error) => post('declined', { seq: c.seq, text: error.message }),
  );
}

function make(fields: Partial<Change>, id: number): Change {
  const task = rows().find((t) => t.id === id);
  const snap = task ?? { id, title: '', done: false };
  return {
    seq: ++seqCounter,
    kind: 'rename',
    id,
    name: snap.title,
    title: snap.title,
    done: snap.done,
    snapshot: { ...snap },
    prevTitle: snap.title,
    prevDone: snap.done,
    undoes: 0,
    status: 'flight',
    ackTick: 0,
    settled: false,
    ...fields,
  };
}

function submit(c: Change) {
  message('');
  changes([...changes(), c]);
  send(c);
}

export function toggle(task: Task) {
  submit(make({ kind: 'done', done: !task.done }, task.id));
}

export function remove(task: Task) {
  if (editingId() === task.id) editingId(0);
  submit(make({ kind: 'delete' }, task.id));
}

export function openEditor(task: Task) {
  draft(task.title);
  editingId(task.id);
}

export function cancelEdit() {
  editingId(0);
}

export function saveEdit(task: Task) {
  const title = draft().trim();
  editingId(0);
  if (title === '' || title === task.title) return;
  submit(make({ kind: 'rename', title }, task.id));
}

export function undo() {
  const top = stack()[stack().length - 1];
  const target = changes().find((c) => c.seq === top);
  if (!target) return;
  if (target.kind === 'rename') {
    submit(make({ kind: 'rename', title: target.prevTitle, undoes: target.seq }, target.id));
  } else if (target.kind === 'done') {
    submit(make({ kind: 'done', done: target.prevDone, undoes: target.seq }, target.id));
  } else {
    submit(
      make(
        { kind: 'restore', snapshot: target.snapshot, name: target.snapshot.title, title: target.snapshot.title, undoes: target.seq },
        target.id,
      ),
    );
  }
}
