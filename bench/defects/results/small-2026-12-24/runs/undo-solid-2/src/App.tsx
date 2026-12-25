import { For, Show, createMemo, createSignal, onSettled } from 'solid-js';
import { deleteTask, fetchTasks, renameTask, restoreTask, setDone } from './api.js';

type Task = { id: number; title: string; done: boolean };

/** a save the page sends; `was` is the title the task showed before the change */
type Op =
  | { kind: 'rename'; id: number; title: string; was: string }
  | { kind: 'done'; id: number; done: boolean; was: string }
  | { kind: 'delete'; id: number; was: string }
  | { kind: 'restore'; id: number; task: Task };

/** how a user change is taken back: the value before it */
type Back = { kind: 'rename'; title: string } | { kind: 'done'; done: boolean } | { kind: 'restore'; task: Task };

/** a user change that Undo can still take back */
type Entry = { seq: number; id: number; back: Back; declined: boolean };

/** a save in the air or accepted but not yet read back; `undid` is the entry an undo takes back */
type Write = { op: Op; status: 'air' | 'accepted'; order: number; entry?: Entry; undid?: Entry };

type State = {
  base: Task[] | null;
  status: 'loading' | 'error' | 'ready';
  error: string;
  writes: Write[];
  live: Entry[];
  message: string;
};

const UNDO_LIMIT = 5;

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** the tasks as the page shows them: the last list read, with the saves not yet read back applied in order */
function project(s: State): Task[] {
  const tasks = new Map<number, Task>();
  for (const t of s.base ?? []) tasks.set(t.id, { ...t });
  for (const w of s.writes) {
    const op = w.op;
    if (op.kind === 'restore') {
      tasks.set(op.id, { ...op.task });
    } else if (op.kind === 'delete') {
      tasks.delete(op.id);
    } else {
      const t = tasks.get(op.id);
      if (!t) continue;
      if (op.kind === 'rename') t.title = op.title;
      else t.done = op.done;
    }
  }
  return [...tasks.values()].sort((a, b) => a.id - b.id);
}

/** the undo list with a change added; the oldest beyond the limit is gone for good */
function insertLive(live: Entry[], entry: Entry): Entry[] {
  return [...live, entry].sort((a, b) => a.seq - b.seq).slice(-UNDO_LIMIT);
}

/** writes are in the order they were made; the leading ones the last read already holds are dropped */
function retire(writes: Write[], cover: number): Write[] {
  let n = 0;
  while (n < writes.length && writes[n].status === 'accepted' && writes[n].order <= cover) n++;
  return writes.slice(n);
}

function failureText(op: Op, reason: string): string {
  switch (op.kind) {
    case 'rename':
      return `could not rename "${op.was}": ${reason}`;
    case 'done':
      return `could not mark "${op.was}" ${op.done ? 'done' : 'not done'}: ${reason}`;
    case 'delete':
      return `could not delete "${op.was}": ${reason}`;
    case 'restore':
      return `could not restore "${op.task.title}": ${reason}`;
  }
}

function TaskRow(props: {
  task: Task;
  onRename: (id: number, title: string) => void;
  onToggle: (id: number) => void;
  onDelete: (id: number) => void;
}) {
  const [editing, setEditing] = createSignal(false);
  const [draft, setDraft] = createSignal('');

  const open = () => {
    setDraft(props.task.title);
    setEditing(true);
  };
  const close = () => setEditing(false);
  const save = () => {
    const title = draft();
    setEditing(false);
    props.onRename(props.task.id, title);
  };

  return (
    <li>
      <span data-testid="task">{props.task.done ? `${props.task.title} (done)` : props.task.title}</span>
      <input
        type="checkbox"
        data-testid="done"
        checked={props.task.done}
        onChange={() => props.onToggle(props.task.id)}
      />
      <button data-testid="edit" onClick={open}>
        edit
      </button>
      <button data-testid="delete" onClick={() => props.onDelete(props.task.id)}>
        delete
      </button>
      <Show when={editing()}>
        <input
          data-testid="title-input"
          value={draft()}
          onInput={(e) => setDraft(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') save();
            else if (e.key === 'Escape') close();
          }}
        />
        <button data-testid="save" onClick={save}>
          save
        </button>
        <button data-testid="cancel" onClick={close}>
          cancel
        </button>
      </Show>
    </li>
  );
}

export default function App() {
  const initial: State = { base: null, status: 'loading', error: '', writes: [], live: [], message: '' };
  let state: State = initial;
  let counter = 0; // numbers the changes, in the order they are made
  let accepted = 0; // saves accepted so far
  let reads = 0; // list reads asked so far
  let applied = 0; // the newest list read applied so far

  const [model, setModel] = createSignal<State>(initial);
  const update = (change: (s: State) => State) => {
    state = change(state);
    setModel(state);
  };

  const rows = createMemo(() => project(model()));
  const saving = () => model().writes.some((w) => w.status === 'air');
  const shown = (id: number): Task | undefined => project(state).find((t) => t.id === id);

  function read(kind: 'load' | 'reload') {
    const no = ++reads;
    const cover = accepted;
    fetchTasks().then(
      (tasks) => {
        if (no < applied) return; // an older read than one already applied
        applied = no;
        update((s) => ({ ...s, base: tasks, status: 'ready', error: '', writes: retire(s.writes, cover) }));
      },
      (error: unknown) => {
        if (kind === 'load') update((s) => ({ ...s, status: 'error', error: messageOf(error) }));
        else update((s) => ({ ...s, message: `could not reload: ${messageOf(error)}` }));
      },
    );
  }

  function accept(write: Write) {
    const order = ++accepted;
    update((s) => ({
      ...s,
      writes: s.writes.map((w) => {
        if (w !== write) return w;
        const next: Write = { ...w, status: 'accepted', order };
        return next;
      }),
    }));
    read('reload');
  }

  function decline(write: Write, reason: string) {
    update((s) => {
      let live = s.live;
      const entry = write.entry;
      if (entry) {
        entry.declined = true;
        live = live.filter((e) => e !== entry);
      }
      const undid = write.undid;
      if (undid && !undid.declined) live = insertLive(live, undid);
      return { ...s, writes: s.writes.filter((w) => w !== write), live, message: failureText(write.op, reason) };
    });
  }

  function save(op: Op, back?: Back, undid?: Entry) {
    const seq = ++counter;
    const entry: Entry | undefined = back ? { seq, id: op.id, back, declined: false } : undefined;
    const write: Write = { op, status: 'air', order: 0, entry, undid };
    update((s) => ({
      ...s,
      writes: [...s.writes, write],
      live: entry ? insertLive(s.live, entry) : s.live,
      message: '',
    }));
    const call: Promise<unknown> =
      op.kind === 'rename'
        ? renameTask(op.id, op.title)
        : op.kind === 'done'
          ? setDone(op.id, op.done)
          : op.kind === 'delete'
            ? deleteTask(op.id)
            : restoreTask(op.id);
    call.then(
      () => accept(write),
      (error: unknown) => decline(write, messageOf(error)),
    );
  }

  function rename(id: number, to: string) {
    const task = shown(id);
    if (!task) return;
    const title = to.trim();
    if (title === '' || title === task.title) return;
    save({ kind: 'rename', id, title, was: task.title }, { kind: 'rename', title: task.title });
  }

  function toggle(id: number) {
    const task = shown(id);
    if (!task) return;
    save({ kind: 'done', id, done: !task.done, was: task.title }, { kind: 'done', done: task.done });
  }

  function remove(id: number) {
    const task = shown(id);
    if (!task) return;
    save({ kind: 'delete', id, was: task.title }, { kind: 'restore', task });
  }

  function undo() {
    const entry = state.live[state.live.length - 1];
    if (!entry) return;
    const now = shown(entry.id)?.title ?? '';
    update((s) => ({ ...s, live: s.live.filter((e) => e !== entry) }));
    const back = entry.back;
    if (back.kind === 'rename') save({ kind: 'rename', id: entry.id, title: back.title, was: now }, undefined, entry);
    else if (back.kind === 'done') save({ kind: 'done', id: entry.id, done: back.done, was: now }, undefined, entry);
    else save({ kind: 'restore', id: entry.id, task: back.task }, undefined, entry);
  }

  function retry() {
    update((s) => ({ ...s, status: 'loading', error: '' }));
    read('load');
  }

  onSettled(() => read('load'));

  const statusText = () => {
    const s = model();
    if (s.status === 'loading') return 'loading tasks';
    if (s.status === 'error') return `tasks error: ${s.error}`;
    return rows().length === 0 ? 'no tasks' : '';
  };

  return (
    <main>
      <h1>Tasks</h1>
      <p data-testid="tasks">{statusText()}</p>
      <Show when={model().status === 'error'}>
        <button data-testid="retry" onClick={retry}>
          retry
        </button>
      </Show>
      <ul>
        <For each={rows()} keyed={(task) => task.id}>
          {(task) => <TaskRow task={task()} onRename={rename} onToggle={toggle} onDelete={remove} />}
        </For>
      </ul>
      <p data-testid="count">{`${rows().filter((t) => t.done).length} of ${rows().length} done`}</p>
      <button data-testid="undo" disabled={model().live.length === 0} onClick={undo}>
        {`Undo (${model().live.length})`}
      </button>
      <p data-testid="saving">{saving() ? 'saving' : ''}</p>
      <p data-testid="message">{model().message}</p>
    </main>
  );
}
