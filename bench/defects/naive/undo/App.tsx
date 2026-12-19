// The naive task list: what a first try gives. It passes the checker and the visible tests, and has the defects the
// hidden tests look for: every answer from the server is shown when it arrives (a save's and a read's), a declined
// save puts back the list as it was at the click, `saving` is one flag the first answer clears, and the undo
// history is only ever pushed to and popped.
import { useEffect, useState } from 'react';
import { type Task, deleteTask, fetchTasks, renameTask, restoreTask, setDone } from './api.js';

type Entry = { kind: 'rename' | 'toggle' | 'delete'; task: Task };

function Row(props: { task: Task; onToggle: () => void; onDelete: () => void; onRename: (title: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const save = () => {
    setEditing(false);
    if (draft.trim() !== '' && draft.trim() !== props.task.title) props.onRename(draft.trim());
  };
  return (
    <li>
      <span data-testid="task">{props.task.done ? `${props.task.title} (done)` : props.task.title}</span>
      <input type="checkbox" data-testid="done" checked={props.task.done} onChange={props.onToggle} />
      <button
        data-testid="edit"
        onClick={() => {
          setDraft(props.task.title);
          setEditing(true);
        }}
      >
        Edit
      </button>
      <button data-testid="delete" onClick={props.onDelete}>
        Delete
      </button>
      {editing && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <input
            data-testid="title-input"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setEditing(false)}
          />
          <button data-testid="save" type="submit">
            Save
          </button>
          <button data-testid="cancel" type="button" onClick={() => setEditing(false)}>
            Cancel
          </button>
        </form>
      )}
    </li>
  );
}

export default function App() {
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [history, setHistory] = useState<Entry[]>([]);

  const load = () => {
    setLoadError(null);
    setTasks(null);
    fetchTasks()
      .then(setTasks)
      .catch((e: Error) => setLoadError(e.message));
  };

  useEffect(() => {
    fetchTasks()
      .then(setTasks)
      .catch((e: Error) => setLoadError(e.message));
  }, []);

  const reload = () => {
    fetchTasks()
      .then(setTasks)
      .catch((e: Error) => setMessage(`could not reload: ${e.message}`));
  };

  const apply = (next: Task[], save: () => Promise<unknown>, failure: string, after?: (saved: unknown) => void) => {
    const before = tasks ?? [];
    setTasks(next);
    setSaving(true);
    setMessage('');
    save()
      .then((saved) => {
        setSaving(false);
        after?.(saved);
        reload();
      })
      .catch((e: Error) => {
        setSaving(false);
        setTasks(before);
        setMessage(`${failure}: ${e.message}`);
      });
  };

  const showSaved = (saved: unknown) => {
    const task = saved as Task;
    setTasks((shown) => (shown ?? []).map((t) => (t.id === task.id ? task : t)));
  };

  const push = (entry: Entry) => setHistory([...history, entry].slice(-5));

  const toggle = (task: Task) => {
    push({ kind: 'toggle', task });
    apply(
      (tasks ?? []).map((t) => (t.id === task.id ? { ...t, done: !t.done } : t)),
      () => setDone(task.id, !task.done),
      `could not mark "${task.title}" ${task.done ? 'not done' : 'done'}`,
      showSaved,
    );
  };

  const remove = (task: Task) => {
    push({ kind: 'delete', task });
    apply(
      (tasks ?? []).filter((t) => t.id !== task.id),
      () => deleteTask(task.id),
      `could not delete "${task.title}"`,
    );
  };

  const rename = (task: Task, title: string) => {
    push({ kind: 'rename', task });
    apply(
      (tasks ?? []).map((t) => (t.id === task.id ? { ...t, title } : t)),
      () => renameTask(task.id, title),
      `could not rename "${task.title}"`,
      showSaved,
    );
  };

  const undo = () => {
    const last = history[history.length - 1];
    if (!last) return;
    setHistory(history.slice(0, -1));
    const { task } = last;
    const current = (tasks ?? []).find((t) => t.id === task.id);
    if (last.kind === 'delete') {
      apply(
        [...(tasks ?? []), task].sort((a, b) => a.id - b.id),
        () => restoreTask(task.id),
        `could not restore "${task.title}"`,
        showSaved,
      );
    } else if (last.kind === 'toggle') {
      apply(
        (tasks ?? []).map((t) => (t.id === task.id ? { ...t, done: task.done } : t)),
        () => setDone(task.id, task.done),
        `could not mark "${current?.title ?? task.title}" ${task.done ? 'done' : 'not done'}`,
        showSaved,
      );
    } else {
      apply(
        (tasks ?? []).map((t) => (t.id === task.id ? { ...t, title: task.title } : t)),
        () => renameTask(task.id, task.title),
        `could not rename "${current?.title ?? task.title}"`,
        showSaved,
      );
    }
  };

  const shown = tasks ?? [];
  const done = shown.filter((t) => t.done).length;

  return (
    <main>
      <p data-testid="saving">{saving ? 'saving' : ''}</p>
      <p data-testid="message">{message}</p>
      <button data-testid="undo" disabled={history.length === 0} onClick={undo}>
        Undo ({history.length})
      </button>
      <section data-testid="tasks">
        {loadError !== null ? (
          <p>
            tasks error: {loadError}{' '}
            <button data-testid="retry" onClick={load}>
              retry
            </button>
          </p>
        ) : tasks === null ? (
          <p>loading tasks</p>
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
        {done} of {shown.length} done
      </p>
    </main>
  );
}
