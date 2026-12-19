import { useEffect, useState, useSyncExternalStore } from 'react';
import { Store } from './store';
import type { Task } from './api.js';

function Row({ task, store }: { task: Task; store: Store }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const close = () => setEditing(false);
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
              else if (e.key === 'Escape') close();
            }}
          />
          <button data-testid="save" onClick={save}>
            save
          </button>
          <button data-testid="cancel" onClick={close}>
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

  let body;
  if (s.loading) body = 'loading tasks';
  else if (s.loadError !== null)
    body = (
      <>
        {`tasks error: ${s.loadError}`}{' '}
        <button data-testid="retry" onClick={() => store.retry()}>
          retry
        </button>
      </>
    );
  else if (s.tasks.length === 0) body = 'no tasks';
  else
    body = (
      <ul>
        {s.tasks.map((t) => (
          <Row key={t.id} task={t} store={store} />
        ))}
      </ul>
    );

  return (
    <div>
      <div data-testid="tasks">{body}</div>
      <div data-testid="count">{`${s.doneCount} of ${s.tasks.length} done`}</div>
      <button data-testid="undo" disabled={s.undoCount === 0} onClick={() => store.undo()}>
        {`Undo (${s.undoCount})`}
      </button>
      <div data-testid="saving">{s.saving ? 'saving' : ''}</div>
      <div data-testid="message">{s.message}</div>
    </div>
  );
}
