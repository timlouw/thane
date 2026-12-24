import { useEffect, useState, useSyncExternalStore } from 'react';
import { createStore } from './store';

export default function App() {
  const [store] = useState(createStore);
  const { status, loadError, rows, undoable, saving, message } = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
  );
  // What is typed in each open editor. Kept here so it outlives a row that is deleted and comes back.
  const [drafts, setDrafts] = useState<ReadonlyMap<number, string>>(new Map());

  useEffect(() => store.start(), [store]);

  const setDraft = (id: number, draft: string | null) =>
    setDrafts((current) => {
      const next = new Map(current);
      if (draft === null) next.delete(id);
      else next.set(id, draft);
      return next;
    });

  const save = (id: number, draft: string) => {
    setDraft(id, null);
    store.rename(id, draft);
  };

  return (
    <main>
      <h1>Tasks</h1>
      <button data-testid="undo" disabled={undoable === 0} onClick={() => store.undo()}>
        Undo ({undoable})
      </button>
      <p data-testid="count">
        {rows.filter((task) => task.done).length} of {rows.length} done
      </p>
      <p data-testid="saving">{saving ? 'saving' : ''}</p>
      <p data-testid="message">{message}</p>
      <div data-testid="tasks">
        {status === 'loading' && <p>loading tasks</p>}
        {status === 'error' && (
          <>
            <p>tasks error: {loadError}</p>
            <button data-testid="retry" onClick={() => store.retry()}>
              retry
            </button>
          </>
        )}
        {status === 'ready' && rows.length === 0 && <p>no tasks</p>}
        {status === 'ready' && rows.length > 0 && (
          <ul>
            {rows.map((task) => {
              const draft = drafts.get(task.id);
              return (
                <li key={task.id}>
                  <span data-testid="task">
                    {task.title}
                    {task.done ? ' (done)' : ''}
                  </span>
                  <input
                    type="checkbox"
                    data-testid="done"
                    aria-label={`done: ${task.title}`}
                    checked={task.done}
                    onChange={() => store.toggle(task.id)}
                  />
                  <button
                    data-testid="edit"
                    onClick={() => {
                      if (draft === undefined) setDraft(task.id, task.title);
                    }}
                  >
                    edit
                  </button>
                  <button data-testid="delete" onClick={() => store.remove(task.id)}>
                    delete
                  </button>
                  {draft !== undefined && (
                    <>
                      <input
                        data-testid="title-input"
                        aria-label="title"
                        autoFocus
                        value={draft}
                        onChange={(event) => setDraft(task.id, event.target.value)}
                        onKeyDown={(event) => {
                          if (event.nativeEvent.isComposing) return;
                          if (event.key === 'Enter') save(task.id, draft);
                          else if (event.key === 'Escape') setDraft(task.id, null);
                        }}
                      />
                      <button data-testid="save" onClick={() => save(task.id, draft)}>
                        save
                      </button>
                      <button data-testid="cancel" onClick={() => setDraft(task.id, null)}>
                        cancel
                      </button>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </main>
  );
}
