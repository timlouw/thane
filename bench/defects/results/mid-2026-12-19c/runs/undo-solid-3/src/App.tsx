import { createMemo, createSignal, For, Show } from 'solid-js';
import { deleteTask, fetchTasks, renameTask, restoreTask, setDone } from './api.js';
import type { Task } from './api.js';

type Change = {
  seq: number;
  kind: 'rename' | 'done' | 'delete' | 'restore';
  id: number;
  title: string;
  done: boolean;
  snapshot: Task | null;
  before: string;
  beforeDone: boolean;
  isUndo: boolean;
  target: number;
  name: string;
  status: 'air' | 'accepted' | 'settled' | 'declined';
  fetchSeq: number;
};

const MAX_UNDO = 5;

export default function App() {
  // Authoritative state lives in plain variables (signal writes are not readable at once);
  // `ver` tells the view that something changed.
  const [ver, setVer] = createSignal(0);
  const bump = () => setVer((v) => v + 1);

  let server: Task[] = [];
  let loadState: 'loading' | 'error' | 'ready' = 'loading';
  let loadError = '';
  let message = '';
  let saving = 0;
  let seqCounter = 0;
  let fetchCounter = 0;
  let lastApplied = 0;
  const log: Change[] = [];

  const [editing, setEditing] = createSignal<Record<number, string>>({});
  let drafts: Record<number, string> = {};

  const computeDisplay = (): Task[] => {
    const map = new Map<number, Task>();
    for (const t of server) map.set(t.id, { ...t });
    for (const c of log) {
      if (c.status !== 'air' && c.status !== 'accepted') continue;
      const t = map.get(c.id);
      if (c.kind === 'rename') {
        if (t) t.title = c.title;
      } else if (c.kind === 'done') {
        if (t) t.done = c.done;
      } else if (c.kind === 'delete') {
        map.delete(c.id);
      } else if (c.snapshot) {
        map.set(c.id, { ...c.snapshot });
      }
    }
    return [...map.values()].sort((a, b) => a.id - b.id);
  };

  const computeStack = (): Change[] => {
    let stack: Change[] = [];
    for (const c of log) {
      if (c.status === 'declined') continue;
      if (c.isUndo) stack = stack.filter((s) => s.seq !== c.target);
      else {
        stack.push(c);
        if (stack.length > MAX_UNDO) stack.shift();
      }
    }
    return stack;
  };

  const display = createMemo(() => {
    ver();
    return computeDisplay();
  });
  const ids = createMemo(() => display().map((t) => t.id));
  const stackSize = createMemo(() => {
    ver();
    return computeStack().length;
  });

  const runFetch = (): number => {
    const seq = ++fetchCounter;
    fetchTasks().then(
      (list) => {
        if (seq > lastApplied) {
          lastApplied = seq;
          server = list;
          loadState = 'ready';
          for (const c of log) {
            if (c.status === 'accepted' && c.fetchSeq <= seq) c.status = 'settled';
          }
          bump();
        }
      },
      (e: unknown) => {
        const m = e instanceof Error ? e.message : String(e);
        if (loadState !== 'ready') {
          if (seq >= fetchCounter) {
            loadState = 'error';
            loadError = m;
            bump();
          }
        } else if (seq > lastApplied) {
          message = `could not reload: ${m}`;
          bump();
        }
      },
    );
    return seq;
  };

  runFetch();

  const retry = () => {
    loadState = 'loading';
    bump();
    runFetch();
  };

  const failText = (c: Change): string => {
    if (c.kind === 'rename') return `could not rename "${c.name}"`;
    if (c.kind === 'done') return `could not mark "${c.name}" ${c.done ? 'done' : 'not done'}`;
    if (c.kind === 'delete') return `could not delete "${c.name}"`;
    return `could not restore "${c.name}"`;
  };

  const send = (c: Change) => {
    saving++;
    let p: Promise<unknown>;
    if (c.kind === 'rename') p = renameTask(c.id, c.title);
    else if (c.kind === 'done') p = setDone(c.id, c.done);
    else if (c.kind === 'delete') p = deleteTask(c.id);
    else p = restoreTask(c.id);
    p.then(
      () => {
        saving--;
        if (c.status === 'air') {
          c.status = 'accepted';
          c.fetchSeq = runFetch();
        }
        bump();
      },
      (e: unknown) => {
        saving--;
        c.status = 'declined';
        message = `${failText(c)}: ${e instanceof Error ? e.message : String(e)}`;
        bump();
      },
    );
  };

  const make = (kind: Change['kind'], id: number, patch: Partial<Change>): Change => {
    const c: Change = {
      seq: ++seqCounter,
      kind,
      id,
      title: '',
      done: false,
      snapshot: null,
      before: '',
      beforeDone: false,
      isUndo: false,
      target: 0,
      name: '',
      status: 'air',
      fetchSeq: 0,
      ...patch,
    };
    log.push(c);
    message = '';
    send(c);
    bump();
    return c;
  };

  const current = (id: number): Task | undefined => computeDisplay().find((t) => t.id === id);

  const toggle = (id: number) => {
    const t = current(id);
    if (!t) return;
    make('done', id, { done: !t.done, beforeDone: t.done, name: t.title });
  };

  const remove = (id: number) => {
    const t = current(id);
    if (!t) return;
    make('delete', id, { snapshot: { ...t }, name: t.title });
  };

  const openEditor = (id: number) => {
    const t = current(id);
    if (!t) return;
    drafts[id] = t.title;
    setEditing((m) => ({ ...m, [id]: t.title }));
  };

  const closeEditor = (id: number) => {
    delete drafts[id];
    setEditing((m) => {
      const n = { ...m };
      delete n[id];
      return n;
    });
  };

  const save = (id: number) => {
    const text = (drafts[id] ?? '').trim();
    closeEditor(id);
    const t = current(id);
    if (!t || text === '' || text === t.title) return;
    make('rename', id, { title: text, before: t.title, name: t.title });
  };

  const undo = () => {
    const stack = computeStack();
    const t = stack[stack.length - 1];
    if (!t) return;
    const base = { isUndo: true, target: t.seq };
    if (t.kind === 'rename') {
      const cur = current(t.id);
      make('rename', t.id, { ...base, title: t.before, name: cur ? cur.title : t.before });
    } else if (t.kind === 'done') {
      const cur = current(t.id);
      make('done', t.id, { ...base, done: t.beforeDone, name: cur ? cur.title : t.name });
    } else if (t.snapshot) {
      make('restore', t.id, { ...base, snapshot: t.snapshot, name: t.snapshot.title });
    }
  };

  const counts = createMemo(() => {
    ver();
    if (loadState !== 'ready') return '0 of 0 done';
    const list = display();
    return `${list.filter((t) => t.done).length} of ${list.length} done`;
  });

  const Row = (props: { id: number }) => {
    const task = createMemo(() => display().find((t) => t.id === props.id));
    return (
      <li>
        <span data-testid="task">
          {task()?.title}
          {task()?.done ? ' (done)' : ''}
        </span>
        <input
          type="checkbox"
          data-testid="done"
          checked={task()?.done ?? false}
          onClick={() => toggle(props.id)}
        />
        <button data-testid="edit" onClick={() => openEditor(props.id)}>
          edit
        </button>
        <button data-testid="delete" onClick={() => remove(props.id)}>
          delete
        </button>
        <Show when={editing()[props.id] !== undefined}>
          <input
            data-testid="title-input"
            value={editing()[props.id] ?? ''}
            onInput={(e) => {
              drafts[props.id] = e.currentTarget.value;
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') save(props.id);
              else if (e.key === 'Escape') closeEditor(props.id);
            }}
          />
          <button data-testid="save" onClick={() => save(props.id)}>
            save
          </button>
          <button data-testid="cancel" onClick={() => closeEditor(props.id)}>
            cancel
          </button>
        </Show>
      </li>
    );
  };

  const view = createMemo(() => {
    ver();
    return loadState;
  });

  return (
    <div>
      <div data-testid="tasks">
        <Show when={view() === 'loading'}>loading tasks</Show>
        <Show when={view() === 'error'}>
          <span>{`tasks error: ${(ver(), loadError)}`}</span>
          <button data-testid="retry" onClick={retry}>
            retry
          </button>
        </Show>
        <Show when={view() === 'ready'}>
          <Show when={ids().length === 0}>no tasks</Show>
          <ul>
            <For each={ids()}>{(id) => <Row id={id} />}</For>
          </ul>
        </Show>
      </div>
      <button data-testid="undo" disabled={stackSize() === 0} onClick={undo}>
        {`Undo (${stackSize()})`}
      </button>
      <span data-testid="saving">{(ver(), saving > 0 ? 'saving' : '')}</span>
      <div data-testid="message">{(ver(), message)}</div>
      <div data-testid="count">{counts()}</div>
    </div>
  );
}
