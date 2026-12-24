import { useEffect, useState, useSyncExternalStore } from 'react';
import { createStore } from './store';

export default function App() {
  const [store] = useState(createStore);
  const { load, rows, undoable, saving, message } = useSyncExternalStore(store.subscribe, store.snapshot);
  // the open editors, by task id: kept here so that one outlives its row being deleted and brought back
  const [drafts, setDrafts] = useState<ReadonlyMap<number, string>>(new Map());

  useEffect(() => store.start(), [store]);

  const edit = (id: number, draft: string) => setDrafts((all) => new Map(all).set(id, draft));
  const close = (id: number) =>
    setDrafts((all) => {
      const next = new Map(all);
      next.delete(id);
      return next;
    });
  const save = (id: number, draft: string) => {
    close(id);
    store.rename(id, draft);
  };

  return (
    <main>
      <h1>Tasks</h1>
      <p data-testid="count">
        {rows.filter((task) => task.done).length} of {rows.length} done
      </p>
      <button data-testid="undo" disabled={undoable === 0} onClick={() => store.undo()}>
        Undo ({undoable})
      </button>
      <p data-testid="saving">{saving ? 'saving' : ''}</p>
      <p data-testid="message">{message}</p>
      <div data-testid="tasks">
        {load.status === 'loading' ? (
          <p>loading tasks</p>
        ) : load.status === 'error' ? (
          <>
            <p>tasks error: {load.message}</p>
            <button data-testid="retry" onClick={() => store.retry()}>
              retry
            </button>
          </>
        ) : rows.length === 0 ? (
          <p>no tasks</p>
        ) : (
          <ul>
            {rows.map((task) => {
              const draft = drafts.get(task.id);
              return (
                <li key={task.id}>
                  <span data-testid="task">
                    {task.title}
                    {task.done ? ' (done)' : ''}
                  </span>
                  <input type="checkbox" data-testid="done" checked={task.done} onChange={() => store.toggle(task.id)} />
                  <button data-testid="edit" onClick={() => draft === undefined && edit(task.id, task.title)}>
                    edit
                  </button>
                  <button data-testid="delete" onClick={() => store.remove(task.id)}>
                    delete
                  </button>
                  {draft !== undefined && (
                    <>
                      <input
                        data-testid="title-input"
                        autoFocus
                        value={draft}
                        onChange={(event) => edit(task.id, event.target.value)}
                        onKeyDown={(event) => {
                          if (event.nativeEvent.isComposing) return;
                          if (event.key === 'Enter') save(task.id, draft);
                          else if (event.key === 'Escape') close(task.id);
                        }}
                      />
                      <button data-testid="save" onClick={() => save(task.id, draft)}>
                        save
                      </button>
                      <button data-testid="cancel" onClick={() => close(task.id)}>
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
