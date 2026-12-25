import { useEffect, useReducer, useRef, type Dispatch } from 'react';
import { deleteTask, fetchTasks, renameTask, restoreTask, setDone, type Task } from './api.js';

/** What a task shows: whether it is on the server's list, and its title and mark. */
type Rec = { present: boolean; title: string; done: boolean };

/** The change a user makes, or the undo of one. */
type Op =
  | { kind: 'rename'; title: string }
  | { kind: 'done'; done: boolean }
  | { kind: 'delete' }
  | { kind: 'restore'; title: string; done: boolean };

type Entry = Op & {
  seq: number;
  taskId: number;
  /** what the task showed just before this change */
  before: { title: string; done: boolean };
  /** for an undo: the seq of the change it takes back */
  undoes?: number;
  /** clock stamp of the accepted save; undefined while the save is in the air */
  acceptedAt?: number;
};

type State = {
  /** the last list read from the server, or null before the first answer */
  server: Task[] | null;
  /** clock stamp of the request that produced `server` */
  serverAt: number;
  loadError: string | null;
  /** every change not declined, in the order made */
  log: Entry[];
  /** the changes Undo can take back, oldest first */
  stack: number[];
  /** editors open on rows: the text in each input */
  drafts: Record<number, string>;
  message: string;
};

type Action =
  | { type: 'loaded'; at: number; tasks: Task[] }
  | { type: 'loadFailed'; at: number; first: boolean; message: string }
  | { type: 'retry' }
  | { type: 'change'; entry: Entry }
  | { type: 'accepted'; seq: number; at: number }
  | { type: 'declined'; seq: number; message: string }
  | { type: 'draft'; id: number; value: string | null };

const STACK_LIMIT = 5;
const FIELDS = ['present', 'title', 'done'] as const;

const initial: State = { server: null, serverAt: 0, loadError: null, log: [], stack: [], drafts: {}, message: '' };

function afterOf(e: Entry): Partial<Rec> {
  switch (e.kind) {
    case 'rename':
      return { title: e.title };
    case 'done':
      return { done: e.done };
    case 'delete':
      return { present: false };
    case 'restore':
      return { present: true, title: e.title, done: e.done };
  }
}

function covered(state: State, e: Entry): boolean {
  return e.acceptedAt !== undefined && e.acceptedAt < state.serverAt;
}

/**
 * What a task shows: the last read from the server, with each field taken from the latest change that set it,
 * unless that change is covered by the read (then the read already has it).
 */
function resolve(state: State, id: number): Rec {
  const row = state.server?.find((t) => t.id === id);
  const out: Rec = row ? { present: true, title: row.title, done: row.done } : { present: false, title: '', done: false };
  const latest: Partial<Record<keyof Rec, Entry>> = {};
  for (const e of state.log) {
    if (e.taskId !== id) continue;
    const after = afterOf(e);
    for (const f of FIELDS) if (after[f] !== undefined) latest[f] = e;
  }
  const p = latest.present;
  if (p && !covered(state, p)) out.present = afterOf(p).present ?? out.present;
  const t = latest.title;
  if (t && !covered(state, t)) out.title = afterOf(t).title ?? out.title;
  const d = latest.done;
  if (d && !covered(state, d)) out.done = afterOf(d).done ?? out.done;
  return out;
}

function rowsOf(state: State): Task[] {
  if (state.server === null) return [];
  const ids = new Set<number>();
  state.server.forEach((t) => ids.add(t.id));
  state.log.forEach((e) => ids.add(e.taskId));
  const rows: Task[] = [];
  for (const id of [...ids].sort((a, b) => a - b)) {
    const r = resolve(state, id);
    if (r.present) rows.push({ id, title: r.title, done: r.done });
  }
  return rows;
}

function label(e: Entry): string {
  switch (e.kind) {
    case 'rename':
      return `could not rename "${e.before.title}": `;
    case 'done':
      return `could not mark "${e.before.title}" ${e.done ? 'done' : 'not done'}: `;
    case 'delete':
      return `could not delete "${e.before.title}": `;
    case 'restore':
      return `could not restore "${e.before.title}": `;
  }
}

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'loaded':
      if (action.at <= state.serverAt) return state;
      return { ...state, server: action.tasks, serverAt: action.at, loadError: null };
    case 'loadFailed':
      if (action.at <= state.serverAt) return state;
      if (action.first) return { ...state, loadError: action.message };
      return { ...state, message: `could not reload: ${action.message}` };
    case 'retry':
      return { ...state, loadError: null };
    case 'change': {
      const e = action.entry;
      const stack =
        e.undoes === undefined
          ? [...state.stack, e.seq].slice(-STACK_LIMIT)
          : state.stack.filter((s) => s !== e.undoes);
      return { ...state, log: [...state.log, e], stack, message: '' };
    }
    case 'accepted':
      return {
        ...state,
        log: state.log.map((e) => (e.seq === action.seq ? { ...e, acceptedAt: action.at } : e)),
      };
    case 'declined': {
      const e = state.log.find((x) => x.seq === action.seq);
      if (!e) return state;
      const log = state.log.filter((x) => x.seq !== action.seq);
      let stack = state.stack.filter((s) => s !== action.seq);
      // a declined undo puts back the change it took back, in its place
      if (e.undoes !== undefined && log.some((x) => x.seq === e.undoes) && !stack.includes(e.undoes)) {
        stack = [...stack, e.undoes].sort((a, b) => a - b).slice(-STACK_LIMIT);
      }
      return { ...state, log, stack, message: label(e) + action.message };
    }
    case 'draft': {
      if (action.value === null) {
        const drafts = Object.fromEntries(Object.entries(state.drafts).filter(([k]) => Number(k) !== action.id));
        return { ...state, drafts };
      }
      return { ...state, drafts: { ...state.drafts, [action.id]: action.value } };
    }
  }
}

type Clock = { current: number };

function stamp(clock: Clock): number {
  clock.current += 1;
  return clock.current;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function reload(dispatch: Dispatch<Action>, clock: Clock, first: boolean): void {
  const at = stamp(clock);
  fetchTasks().then(
    (tasks) => dispatch({ type: 'loaded', at, tasks }),
    (error: unknown) => dispatch({ type: 'loadFailed', at, first, message: messageOf(error) }),
  );
}

function request(e: Entry): Promise<unknown> {
  switch (e.kind) {
    case 'rename':
      return renameTask(e.taskId, e.title);
    case 'done':
      return setDone(e.taskId, e.done);
    case 'delete':
      return deleteTask(e.taskId);
    case 'restore':
      return restoreTask(e.taskId);
  }
}

function save(e: Entry, dispatch: Dispatch<Action>, clock: Clock): void {
  request(e).then(
    () => {
      dispatch({ type: 'accepted', seq: e.seq, at: stamp(clock) });
      reload(dispatch, clock, false);
    },
    (error: unknown) => dispatch({ type: 'declined', seq: e.seq, message: messageOf(error) }),
  );
}

export default function App() {
  const [state, dispatch] = useReducer(reducer, initial);
  const clock = useRef(0);
  const seqs = useRef(0);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    reload(dispatch, clock, true);
  }, []);

  const nextSeq = (): number => {
    seqs.current += 1;
    return seqs.current;
  };

  const change = (entry: Entry): void => {
    dispatch({ type: 'change', entry });
    save(entry, dispatch, clock);
  };

  const rows = rowsOf(state);
  const doneCount = rows.filter((r) => r.done).length;
  const saving = state.log.some((e) => e.acceptedAt === undefined);

  const toggle = (row: Task): void => {
    change({
      seq: nextSeq(),
      taskId: row.id,
      kind: 'done',
      done: !row.done,
      before: { title: row.title, done: row.done },
    });
  };

  const remove = (row: Task): void => {
    change({ seq: nextSeq(), taskId: row.id, kind: 'delete', before: { title: row.title, done: row.done } });
  };

  const commitEdit = (row: Task, draft: string): void => {
    dispatch({ type: 'draft', id: row.id, value: null });
    const title = draft.trim();
    if (title === '' || title === row.title) return;
    change({ seq: nextSeq(), taskId: row.id, kind: 'rename', title, before: { title: row.title, done: row.done } });
  };

  const undo = (): void => {
    const seq = state.stack[state.stack.length - 1];
    if (seq === undefined) return;
    const target = state.log.find((e) => e.seq === seq);
    if (!target) return;
    const now = resolve(state, target.taskId);
    const before = now.present ? { title: now.title, done: now.done } : target.before;
    const meta = { seq: nextSeq(), taskId: target.taskId, before, undoes: target.seq };
    switch (target.kind) {
      case 'rename':
        change({ ...meta, kind: 'rename', title: target.before.title });
        return;
      case 'done':
        change({ ...meta, kind: 'done', done: target.before.done });
        return;
      case 'delete':
        change({ ...meta, kind: 'restore', title: target.before.title, done: target.before.done });
        return;
      case 'restore':
        return;
    }
  };

  const retry = (): void => {
    dispatch({ type: 'retry' });
    reload(dispatch, clock, true);
  };

  return (
    <main>
      <h1>Tasks</h1>
      <section data-testid="tasks">
        {state.server === null ? (
          state.loadError === null ? (
            'loading tasks'
          ) : (
            <>
              tasks error: {state.loadError} <button data-testid="retry" onClick={retry}>retry</button>
            </>
          )
        ) : rows.length === 0 ? (
          'no tasks'
        ) : (
          <ul>
            {rows.map((row) => {
              const draft = state.drafts[row.id];
              return (
                <li key={row.id}>
                  <span data-testid="task">
                    {row.title}
                    {row.done ? ' (done)' : ''}
                  </span>
                  <input type="checkbox" data-testid="done" checked={row.done} onChange={() => toggle(row)} />
                  <button
                    data-testid="edit"
                    onClick={() => dispatch({ type: 'draft', id: row.id, value: row.title })}
                  >
                    edit
                  </button>
                  {draft !== undefined && (
                    <>
                      <input
                        data-testid="title-input"
                        value={draft}
                        onChange={(e) => dispatch({ type: 'draft', id: row.id, value: e.target.value })}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitEdit(row, draft);
                          else if (e.key === 'Escape') dispatch({ type: 'draft', id: row.id, value: null });
                        }}
                      />
                      <button data-testid="save" onClick={() => commitEdit(row, draft)}>
                        save
                      </button>
                      <button data-testid="cancel" onClick={() => dispatch({ type: 'draft', id: row.id, value: null })}>
                        cancel
                      </button>
                    </>
                  )}
                  <button data-testid="delete" onClick={() => remove(row)}>
                    delete
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <p data-testid="count">{`${doneCount} of ${rows.length} done`}</p>
      <button data-testid="undo" disabled={state.stack.length === 0} onClick={undo}>
        {`Undo (${state.stack.length})`}
      </button>
      <p data-testid="saving">{saving ? 'saving' : ''}</p>
      <p data-testid="message">{state.message}</p>
    </main>
  );
}
