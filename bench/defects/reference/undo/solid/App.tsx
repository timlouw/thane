// The reference task list in Solid 2.0. Solid's optimistic writes are taken back when their action's transition is
// over, all of them at once, and an undo history has to take back one change while the others stay, put a declined
// undo's change back, and know which change a later read has caught up with. So the state is kept by hand, in
// plain signals and no action: what the server last said (`server`) apart from the changes laid over it
// (`changes`, oldest first). A change stands while any change of the same task and field is saving, or its list
// read has not arrived; a declined one leaves on its own. The undo history keeps the five latest changes, and an
// undo is a change of its own that remembers the entry it took.
//
// Every event goes through `reduce` into one signal. Reads lag writes until the flush, so the state an event
// handler builds on is kept in `current` as well: two events in one turn each see the one before.
import { createMemo, createSignal, For, Match, Switch } from 'solid-js';
import { type Task, deleteTask, fetchTasks, renameTask, restoreTask, setDone } from './api.js';

type Field = 'title' | 'done' | 'gone';
type Kind = 'rename' | 'toggle' | 'delete';

/** A change the history can take back: the task as it showed before it */
type Entry = { seq: number; kind: Kind; before: Task };

type Change = {
  seq: number;
  id: number;
  field: Field;
  value: string | boolean;
  /** the task to show again when a delete is taken back and the server no longer lists it */
  restores: Task | null;
  saving: boolean;
  /** the read asked after the save was accepted */
  read: number | null;
  /** what the message says when the save is declined */
  failure: string;
  /** an undo's entry, which goes back in the history when the undo is declined */
  undid: Entry | null;
};

type State = {
  first: 'loading' | 'failed' | 'done';
  firstMessage: string;
  server: Task[];
  changes: Change[];
  history: Entry[];
  message: string;
  /** the newest read that has been shown */
  shownRead: number;
};

type Event =
  | { type: 'read'; read: number; tasks: Task[] }
  | { type: 'readFailed'; message: string; first: boolean }
  | { type: 'retry' }
  | { type: 'change'; change: Change; entry: Entry | null }
  | { type: 'accepted'; seq: number; read: number }
  | { type: 'declined'; seq: number; message: string };

const KEEP = 5;
const START: State = {
  first: 'loading',
  firstMessage: '',
  server: [],
  changes: [],
  history: [],
  message: '',
  shownRead: 0,
};

/** Drops the changes of every task field whose saves have all answered and whose last read has arrived */
function settle(changes: Change[], shownRead: number): Change[] {
  const open = new Set<string>();
  for (const c of changes) if (c.saving || c.read === null || c.read > shownRead) open.add(`${c.id} ${c.field}`);
  return changes.filter((c) => open.has(`${c.id} ${c.field}`));
}

function reduce(state: State, event: Event): State {
  switch (event.type) {
    case 'read':
      if (event.read <= state.shownRead) return state;
      return {
        ...state,
        first: 'done',
        server: event.tasks,
        shownRead: event.read,
        changes: settle(state.changes, event.read),
      };
    case 'readFailed':
      return event.first
        ? { ...state, first: 'failed', firstMessage: event.message }
        : { ...state, message: `could not reload: ${event.message}` };
    case 'retry':
      return { ...state, first: 'loading' };
    case 'change': {
      const { change, entry } = event;
      const history =
        change.undid !== null
          ? state.history.filter((e) => e !== change.undid)
          : entry !== null
            ? [...state.history, entry].slice(-KEEP)
            : state.history;
      return { ...state, changes: [...state.changes, change], history, message: '' };
    }
    case 'accepted':
      return {
        ...state,
        changes: state.changes.map((c) => (c.seq === event.seq ? { ...c, saving: false, read: event.read } : c)),
      };
    case 'declined': {
      const declined = state.changes.find((c) => c.seq === event.seq);
      if (declined === undefined) return state;
      const history =
        declined.undid !== null
          ? [...state.history, declined.undid].sort((a, b) => a.seq - b.seq).slice(-KEEP)
          : state.history.filter((e) => e.seq !== declined.seq);
      return {
        ...state,
        changes: settle(
          state.changes.filter((c) => c !== declined),
          state.shownRead,
        ),
        history,
        message: `${declined.failure}: ${event.message}`,
      };
    }
  }
}

/** The tasks as they show: the server's, with every standing change laid over them in order */
function shown(state: State): Task[] {
  const tasks = new Map(state.server.map((task) => [task.id, { ...task }]));
  const gone = new Set<number>();
  for (const c of state.changes) {
    if (c.field === 'gone') {
      if (c.value) gone.add(c.id);
      else {
        gone.delete(c.id);
        if (!tasks.has(c.id) && c.restores !== null) tasks.set(c.id, { ...c.restores });
      }
      continue;
    }
    const task = tasks.get(c.id);
    if (task === undefined) continue;
    if (c.field === 'title') task.title = c.value as string;
    else task.done = c.value as boolean;
  }
  return [...tasks.values()].filter((task) => !gone.has(task.id)).sort((a, b) => a.id - b.id);
}

const marked = (done: boolean): string => (done ? 'done' : 'not done');

function Row(props: { task: Task; onToggle: () => void; onDelete: () => void; onRename: (title: string) => void }) {
  // What is typed lives in this signal, which nothing but the input writes: a new answer re-renders the row's
  // task, not the draft
  const [draft, setDraft] = createSignal<string | null>(null);
  const save = (): void => {
    const typed = draft();
    if (typed === null) return;
    const title = typed.trim();
    setDraft(null);
    if (title !== '' && title !== props.task.title) props.onRename(title);
  };
  return (
    <li>
      <span data-testid="task">{props.task.done ? `${props.task.title} (done)` : props.task.title}</span>{' '}
      <input type="checkbox" data-testid="done" checked={props.task.done} onChange={() => props.onToggle()} />
      <button data-testid="edit" onClick={() => setDraft(props.task.title)}>
        Edit
      </button>
      <button data-testid="delete" onClick={() => props.onDelete()}>
        Delete
      </button>
      <Switch>
        <Match when={draft() !== null}>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              save();
            }}
          >
            <input
              data-testid="title-input"
              value={draft() ?? ''}
              onInput={(event) => setDraft(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') setDraft(null);
              }}
            />
            <button data-testid="save" type="submit">
              Save
            </button>
            <button data-testid="cancel" type="button" onClick={() => setDraft(null)}>
              Cancel
            </button>
          </form>
        </Match>
      </Switch>
    </li>
  );
}

export default function App() {
  let current = START;
  const [state, setState] = createSignal(START);
  const dispatch = (event: Event): void => {
    current = reduce(current, event);
    setState(current);
  };

  let reads = 0;
  let seqs = 0;
  const read = (first: boolean): number => {
    const mine = ++reads;
    fetchTasks().then(
      (tasks) => dispatch({ type: 'read', read: mine, tasks }),
      (thrown: Error) => dispatch({ type: 'readFailed', message: thrown.message, first }),
    );
    return mine;
  };
  read(true);

  const tasks = createMemo(() => shown(state()));
  const done = createMemo(() => tasks().filter((task) => task.done).length);

  const make = (
    task: Task,
    field: Field,
    value: string | boolean,
    failure: string,
    save: () => Promise<unknown>,
    kind: Kind | null,
    undid: Entry | null = null,
  ): void => {
    const seq = ++seqs;
    const change: Change = {
      seq,
      id: task.id,
      field,
      value,
      restores: field === 'gone' && value === false ? task : null,
      saving: true,
      read: null,
      failure,
      undid,
    };
    dispatch({ type: 'change', change, entry: kind === null ? null : { seq, kind, before: task } });
    save().then(
      () => dispatch({ type: 'accepted', seq, read: read(false) }),
      (thrown: Error) => dispatch({ type: 'declined', seq, message: thrown.message }),
    );
  };

  const toggle = (task: Task): void =>
    make(
      task,
      'done',
      !task.done,
      `could not mark "${task.title}" ${marked(!task.done)}`,
      () => setDone(task.id, !task.done),
      'toggle',
    );
  const remove = (task: Task): void =>
    make(task, 'gone', true, `could not delete "${task.title}"`, () => deleteTask(task.id), 'delete');
  const rename = (task: Task, title: string): void =>
    make(task, 'title', title, `could not rename "${task.title}"`, () => renameTask(task.id, title), 'rename');

  const undo = (): void => {
    const entry = current.history.at(-1);
    if (entry === undefined) return;
    const { before } = entry;
    const now = shown(current).find((task) => task.id === before.id) ?? before;
    if (entry.kind === 'rename') {
      const failure = `could not rename "${now.title}"`;
      make(now, 'title', before.title, failure, () => renameTask(before.id, before.title), null, entry);
    } else if (entry.kind === 'toggle') {
      const failure = `could not mark "${now.title}" ${marked(before.done)}`;
      make(now, 'done', before.done, failure, () => setDone(before.id, before.done), null, entry);
    } else {
      make(before, 'gone', false, `could not restore "${before.title}"`, () => restoreTask(before.id), null, entry);
    }
  };

  return (
    <main>
      <p data-testid="saving">{state().changes.some((c) => c.saving) ? 'saving' : ''}</p>
      <p data-testid="message">{state().message}</p>
      <button data-testid="undo" disabled={state().history.length === 0} onClick={undo}>
        Undo ({state().history.length})
      </button>
      <section data-testid="tasks">
        <Switch>
          <Match when={state().first === 'loading'}>
            <p>loading tasks</p>
          </Match>
          <Match when={state().first === 'failed'}>
            <p>
              tasks error: {state().firstMessage}{' '}
              <button
                data-testid="retry"
                onClick={() => {
                  dispatch({ type: 'retry' });
                  read(true);
                }}
              >
                retry
              </button>
            </p>
          </Match>
          <Match when={state().first === 'done'}>
            <ul>
              <For each={tasks()} keyed={(task) => task.id} fallback={<p>no tasks</p>}>
                {(task) => (
                  <Row
                    task={task()}
                    onToggle={() => toggle(task())}
                    onDelete={() => remove(task())}
                    onRename={(title) => rename(task(), title)}
                  />
                )}
              </For>
            </ul>
          </Match>
        </Switch>
      </section>
      <p data-testid="count">
        {done()} of {tasks().length} done
      </p>
    </main>
  );
}
