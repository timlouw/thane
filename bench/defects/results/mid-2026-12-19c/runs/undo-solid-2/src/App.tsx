import { createMemo, createSignal, For, Show, untrack } from 'solid-js';
import { fetchTasks, renameTask, setDone, deleteTask, restoreTask } from './api.js';
import type { Task } from './api.d.ts';

type Kind = 'rename' | 'done' | 'delete' | 'restore';
type Entry = {
  seq: number;
  kind: Kind;
  id: number;
  title: string; // rename value
  done: boolean; // done value
  label: string; // title shown before the change
  snap: Task; // the task as shown before the change
  undoOf: number; // seq of the change taken back, or 0
  status: 'air' | 'ok' | 'declined';
  needFetch: number;
  resolved: boolean;
};

// plain mirrors of the state, so every handler reads the latest values at once
let S: Task[] | null = null;
let L: Entry[] = [];
let seqCounter = 0;
let fetchSeq = 0;
let landedMax = 0;

const [rev, setRev] = createSignal(0);
const [loadState, setLoadState] = createSignal<'loading' | 'error' | 'ok'>('loading');
const [loadError, setLoadError] = createSignal('');
const [message, setMessage] = createSignal('');

function bump() {
  setRev((n) => n + 1);
}

function unresolved(e: Entry) {
  return e.status === 'air' || (e.status === 'ok' && !e.resolved);
}

function compute(list: Task[] | null, log: Entry[]): Task[] {
  const base = new Map<number, Task>();
  for (const t of list ?? []) base.set(t.id, { ...t });
  const live = log.filter(unresolved);
  for (const e of live) if (!base.has(e.id)) base.set(e.id, { ...e.snap });
  const gone = new Set<number>();
  for (const e of live) {
    const t = base.get(e.id);
    if (!t) continue;
    if (e.kind === 'rename') t.title = e.title;
    else if (e.kind === 'done') t.done = e.done;
    else if (e.kind === 'delete') gone.add(e.id);
    else gone.delete(e.id);
  }
  return [...base.values()].filter((t) => !gone.has(t.id)).sort((a, b) => a.id - b.id);
}

function undoStack(log: Entry[]): Entry[] {
  const declined = new Set(log.filter((e) => e.status === 'declined').map((e) => e.seq));
  let stack: Entry[] = [];
  for (const e of log) {
    if (e.status === 'declined') continue;
    if (e.undoOf) {
      if (declined.has(e.undoOf)) continue;
      stack = stack.filter((x) => x.seq !== e.undoOf);
    } else {
      stack.push(e);
      if (stack.length > 5) stack.shift();
    }
  }
  return stack;
}

function replace(seq: number, patch: Partial<Entry>) {
  L = L.map((e) => (e.seq === seq ? { ...e, ...patch } : e));
}

function startFetch(first: boolean) {
  const id = ++fetchSeq;
  fetchTasks().then(
    (r) => {
      if (id < landedMax) return;
      landedMax = id;
      S = r;
      L = L.map((e) => (e.status === 'ok' && !e.resolved && e.needFetch <= id ? { ...e, resolved: true } : e));
      setLoadState('ok');
      bump();
    },
    (err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      if (first) {
        if (S === null) {
          setLoadError(msg);
          setLoadState('error');
        }
      } else if (id > landedMax) {
        setMessage(`could not reload: ${msg}`);
      }
    },
  );
  return id;
}

function declineText(e: Entry, msg: string) {
  if (e.kind === 'rename') return `could not rename "${e.label}": ${msg}`;
  if (e.kind === 'done') return `could not mark "${e.label}" ${e.done ? 'done' : 'not done'}: ${msg}`;
  if (e.kind === 'delete') return `could not delete "${e.label}": ${msg}`;
  return `could not restore "${e.label}": ${msg}`;
}

function send(e: Entry) {
  let p: Promise<unknown>;
  if (e.kind === 'rename') p = renameTask(e.id, e.title);
  else if (e.kind === 'done') p = setDone(e.id, e.done);
  else if (e.kind === 'delete') p = deleteTask(e.id);
  else p = restoreTask(e.id);
  p.then(
    () => {
      const need = startFetch(false);
      replace(e.seq, { status: 'ok', needFetch: need });
      bump();
    },
    (err: unknown) => {
      replace(e.seq, { status: 'declined' });
      setMessage(declineText(e, err instanceof Error ? err.message : String(err)));
      bump();
    },
  );
}

function current(id: number): Task | undefined {
  return compute(S, L).find((t) => t.id === id);
}

function makeChange(
  id: number,
  kind: Kind,
  vals: { title?: string; done?: boolean },
  undoOf: number,
  snapOverride?: Task,
  labelOverride?: string,
) {
  const cur = current(id);
  const snap = snapOverride ?? cur;
  if (!snap) return;
  const e: Entry = {
    seq: ++seqCounter,
    kind,
    id,
    title: vals.title ?? snap.title,
    done: vals.done ?? snap.done,
    label: labelOverride ?? (cur ? cur.title : snap.title),
    snap: { ...snap },
    undoOf,
    status: 'air',
    needFetch: 0,
    resolved: false,
  };
  L = [...L, e];
  setMessage('');
  bump();
  send(e);
}

function toggle(id: number) {
  const t = current(id);
  if (!t) return;
  makeChange(id, 'done', { done: !t.done }, 0);
}

function remove(id: number) {
  makeChange(id, 'delete', {}, 0);
}

function rename(id: number, title: string) {
  const t = current(id);
  const next = title.trim();
  if (!t || next === '' || next === t.title) return;
  makeChange(id, 'rename', { title: next }, 0);
}

function undo() {
  const stack = undoStack(L);
  const target = stack[stack.length - 1];
  if (!target) return;
  if (target.kind === 'rename') makeChange(target.id, 'rename', { title: target.snap.title }, target.seq);
  else if (target.kind === 'done') makeChange(target.id, 'done', { done: target.snap.done }, target.seq);
  else makeChange(target.id, 'restore', {}, target.seq, target.snap, target.label);
}

startFetch(true);

function Row(props: { id: number }) {
  const [editing, setEditing] = createSignal(false);
  const task = createMemo(() => {
    rev();
    return current(props.id);
  });
  let input: HTMLInputElement | undefined;

  const save = () => {
    const v = input ? input.value : '';
    setEditing(false);
    rename(props.id, v);
  };
  const cancel = () => setEditing(false);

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
      <button data-testid="edit" onClick={() => setEditing(true)}>
        edit
      </button>
      <button data-testid="delete" onClick={() => remove(props.id)}>
        delete
      </button>
      <Show when={editing()}>
        <input
          data-testid="title-input"
          ref={(el) => {
            input = el;
            el.value = untrack(() => task()?.title ?? '');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              save();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              cancel();
            }
          }}
        />
        <button data-testid="save" onClick={save}>
          save
        </button>
        <button data-testid="cancel" onClick={cancel}>
          cancel
        </button>
      </Show>
    </li>
  );
}

export default function App() {
  const rows = createMemo(() => {
    rev();
    return compute(S, L);
  });
  const ids = createMemo(() => rows().map((t) => t.id));
  const undoCount = createMemo(() => {
    rev();
    return undoStack(L).length;
  });
  const saving = createMemo(() => {
    rev();
    return L.some((e) => e.status === 'air');
  });

  return (
    <div>
      <div data-testid="tasks">
        <Show when={loadState() === 'ok'} fallback={
          <Show when={loadState() === 'error'} fallback={<span>loading tasks</span>}>
            <span>tasks error: {loadError()}</span>
            <button
              data-testid="retry"
              onClick={() => {
                setLoadState('loading');
                startFetch(true);
              }}
            >
              retry
            </button>
          </Show>
        }>
          <Show when={ids().length > 0} fallback={<span>no tasks</span>}>
            <ul>
              <For each={ids()}>{(id) => <Row id={id} />}</For>
            </ul>
          </Show>
        </Show>
      </div>
      <button data-testid="undo" disabled={undoCount() === 0} onClick={undo}>
        Undo ({undoCount()})
      </button>
      <div data-testid="saving">{saving() ? 'saving' : ''}</div>
      <div data-testid="message">{message()}</div>
      <div data-testid="count">
        {rows().filter((t) => t.done).length} of {rows().length} done
      </div>
    </div>
  );
}
