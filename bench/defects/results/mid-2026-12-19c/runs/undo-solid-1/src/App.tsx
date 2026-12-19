import { createSignal, createMemo, For, Match, Switch, Show, onSettled } from 'solid-js';
import { fetchTasks, renameTask, setDone, deleteTask, restoreTask } from './api.js';
import type { Task } from './api.js';

type Kind = 'rename' | 'done' | 'delete' | 'restore';

interface Change {
  kind: Kind;
  id: number;
  title: string; // new title (rename)
  done: boolean; // new done mark (done)
  name: string; // title shown before the change
  beforeDone: boolean;
  snapshot: Task; // task as shown before the change
  isUndo: boolean;
  target: Change | null;
  status: 'air' | 'accepted' | 'declined';
  fetchTok: number;
  retired: boolean;
}

const MAX_UNDO = 5;

function isUndone(c: Change, log: Change[]): boolean {
  return log.some((u) => u.isUndo && u.target === c && u.status !== 'declined');
}

function isLive(c: Change, log: Change[]): boolean {
  if (c.status === 'declined' || c.retired) return false;
  if (!c.isUndo && isUndone(c, log)) return false;
  return true;
}

function display(base: Task[], log: Change[]): Task[] {
  let list = base.map((t) => ({ ...t }));
  for (const c of log) {
    if (!isLive(c, log)) continue;
    if (c.kind === 'rename') {
      list = list.map((t) => (t.id === c.id ? { ...t, title: c.title } : t));
    } else if (c.kind === 'done') {
      list = list.map((t) => (t.id === c.id ? { ...t, done: c.done } : t));
    } else if (c.kind === 'delete') {
      list = list.filter((t) => t.id !== c.id);
    } else if (!list.some((t) => t.id === c.id)) {
      list = [...list, { ...c.snapshot }].sort((a, b) => a.id - b.id);
    }
  }
  return list;
}

function undoStack(log: Change[]): Change[] {
  const stack: Change[] = [];
  for (const c of log) {
    if (c.status === 'declined') continue;
    if (!c.isUndo) {
      stack.push(c);
      if (stack.length > MAX_UNDO) stack.shift();
    } else if (c.target) {
      const i = stack.indexOf(c.target);
      if (i >= 0) stack.splice(i, 1);
    }
  }
  return stack;
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function failText(c: Change): string {
  switch (c.kind) {
    case 'rename':
      return `could not rename "${c.name}"`;
    case 'done':
      return `could not mark "${c.name}" ${c.done ? 'done' : 'not done'}`;
    case 'delete':
      return `could not delete "${c.name}"`;
    default:
      return `could not restore "${c.name}"`;
  }
}

export default function App() {
  // authoritative state (read synchronously by handlers) mirrored into signals
  let logArr: Change[] = [];
  let baseArr: Task[] = [];
  let tokCounter = 0;
  let appliedTok = 0;
  let ready = false;

  const [log, setLog] = createSignal<Change[]>([]);
  const [base, setBase] = createSignal<Task[]>([]);
  const [phase, setPhase] = createSignal<'loading' | 'error' | 'ready'>('loading');
  const [loadError, setLoadError] = createSignal('');
  const [message, setMessage] = createSignal('');
  const [editors, setEditors] = createSignal<Record<number, string>>({});

  const tasks = createMemo(() => display(base(), log()));
  const stack = createMemo(() => undoStack(log()));
  const saving = createMemo(() => log().some((c) => c.status === 'air'));
  const doneCount = createMemo(() => tasks().filter((t) => t.done).length);

  const commit = () => {
    setLog([...logArr]);
  };

  const runFetch = (initial: boolean) => {
    const tok = ++tokCounter;
    fetchTasks().then(
      (list) => {
        if (tok < appliedTok) return;
        appliedTok = tok;
        baseArr = list.map((t) => ({ ...t }));
        ready = true;
        for (const c of logArr) {
          if (c.status === 'accepted' && c.fetchTok <= tok) c.retired = true;
        }
        setBase(baseArr);
        setPhase('ready');
        commit();
      },
      (e: unknown) => {
        if (initial && !ready) {
          setLoadError(errorText(e));
          setPhase('error');
        } else if (tok > appliedTok) {
          setMessage(`could not reload: ${errorText(e)}`);
        }
      },
    );
  };

  const retry = () => {
    setPhase('loading');
    runFetch(true);
  };

  onSettled(() => {
    runFetch(true);
  });

  const send = (c: Change) => {
    logArr.push(c);
    setMessage('');
    commit();
    let p: Promise<unknown>;
    if (c.kind === 'rename') p = renameTask(c.id, c.title);
    else if (c.kind === 'done') p = setDone(c.id, c.done);
    else if (c.kind === 'delete') p = deleteTask(c.id);
    else p = restoreTask(c.id);
    p.then(
      () => {
        c.status = 'accepted';
        c.fetchTok = tokCounter + 1;
        commit();
        runFetch(false);
      },
      (e: unknown) => {
        c.status = 'declined';
        setMessage(`${failText(c)}: ${errorText(e)}`);
        commit();
      },
    );
  };

  const current = () => display(baseArr, logArr);

  const make = (kind: Kind, t: Task, extra: Partial<Change>): Change => ({
    kind,
    id: t.id,
    title: t.title,
    done: t.done,
    name: t.title,
    beforeDone: t.done,
    snapshot: { ...t },
    isUndo: false,
    target: null,
    status: 'air',
    fetchTok: 0,
    retired: false,
    ...extra,
  });

  const toggle = (id: number) => {
    const t = current().find((x) => x.id === id);
    if (!t) return;
    send(make('done', t, { done: !t.done }));
  };

  const remove = (id: number) => {
    const t = current().find((x) => x.id === id);
    if (!t) return;
    send(make('delete', t, {}));
  };

  const openEditor = (id: number, title: string) => {
    setEditors((m) => ({ ...m, [id]: title }));
  };
  const closeEditor = (id: number) => {
    setEditors((m) => {
      const n = { ...m };
      delete n[id];
      return n;
    });
  };
  const draft = (id: number, value: string) => {
    setEditors((m) => ({ ...m, [id]: value }));
  };

  const save = (id: number, raw: string) => {
    closeEditor(id);
    const title = raw.trim();
    const t = current().find((x) => x.id === id);
    if (!t || title === '' || title === t.title) return;
    send(make('rename', t, { title }));
  };

  const undo = () => {
    const s = undoStack(logArr);
    const target = s[s.length - 1];
    if (!target) return;
    const shown = current().find((x) => x.id === target.id);
    if (target.kind === 'rename') {
      send(
        make('rename', shown ?? target.snapshot, {
          title: target.name,
          isUndo: true,
          target,
        }),
      );
    } else if (target.kind === 'done') {
      send(
        make('done', shown ?? target.snapshot, {
          done: target.beforeDone,
          isUndo: true,
          target,
        }),
      );
    } else {
      send(
        make('restore', target.snapshot, {
          name: target.snapshot.title,
          isUndo: true,
          target,
        }),
      );
    }
  };

  return (
    <div>
      <div data-testid="tasks">
        <Switch>
          <Match when={phase() === 'loading'}>loading tasks</Match>
          <Match when={phase() === 'error'}>{`tasks error: ${loadError()}`}</Match>
          <Match when={phase() === 'ready'}>
            <Show when={tasks().length > 0} fallback="no tasks">
              <ul>
                <For each={tasks()} keyed={(t) => t.id}>
                  {(item) => (
                    <li>
                      <span data-testid="task">
                        {item().title + (item().done ? ' (done)' : '')}
                      </span>
                      <input
                        type="checkbox"
                        data-testid="done"
                        checked={item().done}
                        onClick={() => toggle(item().id)}
                      />
                      <button data-testid="edit" onClick={() => openEditor(item().id, item().title)}>
                        edit
                      </button>
                      <button data-testid="delete" onClick={() => remove(item().id)}>
                        delete
                      </button>
                      <Show when={editors()[item().id] !== undefined}>
                        <input
                          data-testid="title-input"
                          value={editors()[item().id] ?? ''}
                          onInput={(e) => draft(item().id, e.currentTarget.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') save(item().id, e.currentTarget.value);
                            else if (e.key === 'Escape') closeEditor(item().id);
                          }}
                        />
                        <button
                          data-testid="save"
                          onClick={() => save(item().id, editors()[item().id] ?? '')}
                        >
                          save
                        </button>
                        <button data-testid="cancel" onClick={() => closeEditor(item().id)}>
                          cancel
                        </button>
                      </Show>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </Match>
        </Switch>
      </div>
      <Show when={phase() === 'error'}>
        <button data-testid="retry" onClick={retry}>
          retry
        </button>
      </Show>
      <button data-testid="undo" disabled={stack().length === 0} onClick={undo}>
        {`Undo (${stack().length})`}
      </button>
      <div data-testid="saving">{saving() ? 'saving' : ''}</div>
      <div data-testid="message">{message()}</div>
      <div data-testid="count">{`${doneCount()} of ${tasks().length} done`}</div>
    </div>
  );
}
