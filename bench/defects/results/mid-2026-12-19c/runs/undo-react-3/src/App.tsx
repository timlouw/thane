import { useEffect, useState, useSyncExternalStore } from 'react';
import { Store, visibleTasks } from './store';
import type { Task } from './api.js';

function Row({ task, store }: { task: Task; store: Store }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');

  const save = () => {
    setEditing(false);
    store.rename(task.id, draft);
  };

  return (
    <li>
      <span data-testid="task">{task.done ? `${task.title} (done)` : task.title}</span>
      <input type="checkbox" data-testid="done" checked={task.done} onChange={() => store.toggle(task.id)} />
      <button
        data-testid="edit"
        onClick={() => {
          setDraft(task.title);
          setEditing(true);
        }}
      >
        edit
      </button>
      <button data-testid="delete" onClick={() => store.remove(task.id)}>
        delete
      </button>
      {editing && (
        <span>
          <input
            data-testid="title-input"
            value={draft}
            autoFocus
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') save();
              else if (e.key === 'Escape') setEditing(false);
            }}
          />
          <button data-testid="save" onClick={save}>
            save
          </button>
          <button data-testid="cancel" onClick={() => setEditing(false)}>
            cancel
          </button>
        </span>
      )}
    </li>
  );
}

export default function App() {
  const [store] = useState(() => new Store());
  const s = useSyncExternalStore(store.subscribe, store.getSnapshot);
  useEffect(() => {
    store.start();
  }, [store]);

  const tasks = visibleTasks(s);
  const done = tasks.filter((t) => t.done).length;

  let body;
  if (s.phase === 'loading') body = <p>loading tasks</p>;
  else if (s.phase === 'error')
    body = (
      <div>
        <p>tasks error: {s.error}</p>
        <button data-testid="retry" onClick={() => store.retry()}>
          retry
        </button>
      </div>
    );
  else if (tasks.length === 0) body = <p>no tasks</p>;
  else
    body = (
      <ul>
        {tasks.map((t) => (
          <Row key={t.id} task={t} store={store} />
        ))}
      </ul>
    );

  return (
    <div>
      <div data-testid="tasks">{body}</div>
      <p data-testid="count">
        {s.phase === 'ready' ? `${done} of ${tasks.length} done` : '0 of 0 done'}
      </p>
      <button data-testid="undo" disabled={s.stack.length === 0} onClick={() => store.undo()}>
        {`Undo (${s.stack.length})`}
      </button>
      <p data-testid="saving">{s.saving > 0 ? 'saving' : ''}</p>
      <p data-testid="message">{s.message}</p>
    </div>
  );
}
