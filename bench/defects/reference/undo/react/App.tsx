// The reference task list in React 19: one reducer, no library. What the server last said (`server`) is kept apart
// from the changes laid over it (`changes`, oldest first). A change stands while any change of the same task and
// field is saving, or its list read has not arrived; a declined one leaves on its own. The undo history keeps the
// five latest changes, and an undo is a change of its own that remembers the entry it took, to put it back.
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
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

const byAge = (a: Entry, b: Entry): number => a.seq - b.seq;

function reduce(state: State, event: Event): State {
  switch (event.type) {
    case 'read': {
      if (event.read <= state.shownRead) return state;
      return {
        ...state,
        first: 'done',
        server: event.tasks,
        shownRead: event.read,
        changes: settle(state.changes, event.read),
      };
    }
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
          ? [...state.history, declined.undid].sort(byAge).slice(-KEEP)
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

function Row(props: { task: Task; onToggle: () => void; onDelete: () => void; onRename: (title: string) => void }) {
  const { task } = props;
  const [draft, setDraft] = useState<string | null>(null);
  const save = (): void => {
    if (draft === null) return;
    const title = draft.trim();
    setDraft(null);
    if (title !== '' && title !== task.title) props.onRename(title);
  };
  return (
    <li>
      <span data-testid="task">{task.done ? `${task.title} (done)` : task.title}</span>{' '}
      <input type="checkbox" data-testid="done" checked={task.done} onChange={props.onToggle} />
      <button data-testid="edit" onClick={() => setDraft(task.title)}>
        Edit
      </button>
      <button data-testid="delete" onClick={props.onDelete}>
        Delete
      </button>
      {draft !== null && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <input
            data-testid="title-input"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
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
      )}
    </li>
  );
}

const marked = (done: boolean): string => (done ? 'done' : 'not done');

export default function App() {
  const [state, dispatch] = useReducer(reduce, START);
  const reads = useRef(0);
  const seqs = useRef(0);

  const read = useCallback((first: boolean): number => {
    const mine = ++reads.current;
    fetchTasks().then(
      (tasks) => dispatch({ type: 'read', read: mine, tasks }),
      (thrown: Error) => dispatch({ type: 'readFailed', message: thrown.message, first }),
    );
    return mine;
  }, []);

  useEffect(() => {
    read(true);
  }, [read]);

  const tasks = shown(state);

  const make = (
    task: Task,
    field: Field,
    value: string | boolean,
    failure: string,
    save: () => Promise<unknown>,
    kind: Kind | null,
    undid: Entry | null = null,
  ): void => {
    const seq = ++seqs.current;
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
    const entry = state.history.at(-1);
    if (entry === undefined) return;
    const { before } = entry;
    const now = tasks.find((task) => task.id === before.id) ?? before;
    if (entry.kind === 'rename') {
      make(
        now,
        'title',
        before.title,
        `could not rename "${now.title}"`,
        () => renameTask(before.id, before.title),
        null,
        entry,
      );
    } else if (entry.kind === 'toggle') {
      const failure = `could not mark "${now.title}" ${marked(before.done)}`;
      make(now, 'done', before.done, failure, () => setDone(before.id, before.done), null, entry);
    } else {
      make(before, 'gone', false, `could not restore "${before.title}"`, () => restoreTask(before.id), null, entry);
    }
  };

  const done = tasks.filter((task) => task.done).length;
  const saving = state.changes.some((c) => c.saving);

  return (
    <main>
      <p data-testid="saving">{saving ? 'saving' : ''}</p>
      <p data-testid="message">{state.message}</p>
      <button data-testid="undo" disabled={state.history.length === 0} onClick={undo}>
        Undo ({state.history.length})
      </button>
      <section data-testid="tasks">
        {state.first === 'loading' ? (
          <p>loading tasks</p>
        ) : state.first === 'failed' ? (
          <p>
            tasks error: {state.firstMessage}{' '}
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
        ) : tasks.length === 0 ? (
          <p>no tasks</p>
        ) : (
          <ul>
            {tasks.map((task) => (
              <Row
                key={task.id}
                task={task}
                onToggle={() => toggle(task)}
                onDelete={() => remove(task)}
                onRename={(title) => rename(task, title)}
              />
            ))}
          </ul>
        )}
      </section>
      <p data-testid="count">
        {done} of {tasks.length} done
      </p>
    </main>
  );
}
