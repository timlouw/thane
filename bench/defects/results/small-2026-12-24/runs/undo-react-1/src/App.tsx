import { useEffect, useState, useSyncExternalStore } from 'react';
import type { KeyboardEvent } from 'react';
import { TaskStore } from './tasks';

export default function App() {
  const [store] = useState(() => new TaskStore());
  useSyncExternalStore(store.subscribe, store.getVersion);
  useEffect(() => {
    store.start();
  }, [store]);

  const view = store.view();
  const doneCount = view.rows.filter((t) => t.done).length;
  const editing = view.editing;

  function onEditKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') store.commitEdit();
    else if (event.key === 'Escape') store.cancelEdit();
  }

  return (
    <main>
      <h1>Tasks</h1>
      <section data-testid="tasks">
        {view.load === 'loading' && <p>loading tasks</p>}
        {view.load === 'error' && (
          <p>
            {`tasks error: ${view.loadError}`}{' '}
            <button data-testid="retry" onClick={() => store.retry()}>
              retry
            </button>
          </p>
        )}
        {view.load === 'ready' && view.rows.length === 0 && <p>no tasks</p>}
        <ul>
          {view.rows.map((task) => (
            <li key={task.id}>
              <span data-testid="task">
                {task.title}
                {task.done ? ' (done)' : ''}
              </span>{' '}
              <input
                type="checkbox"
                data-testid="done"
                checked={task.done}
                onChange={() => store.toggle(task.id)}
              />{' '}
              <button data-testid="edit" onClick={() => store.beginEdit(task.id)}>
                edit
              </button>{' '}
              <button data-testid="delete" onClick={() => store.remove(task.id)}>
                delete
              </button>
              {editing && editing.id === task.id && (
                <>
                  {' '}
                  <input
                    data-testid="title-input"
                    value={editing.draft}
                    onChange={(event) => store.setDraft(event.target.value)}
                    onKeyDown={onEditKey}
                  />{' '}
                  <button data-testid="save" onClick={() => store.commitEdit()}>
                    save
                  </button>{' '}
                  <button data-testid="cancel" onClick={() => store.cancelEdit()}>
                    cancel
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      </section>
      <button data-testid="undo" disabled={view.undoCount === 0} onClick={() => store.undo()}>
        {`Undo (${view.undoCount})`}
      </button>
      <p data-testid="count">{`${doneCount} of ${view.rows.length} done`}</p>
      <p data-testid="saving">{view.saving ? 'saving' : ''}</p>
      <p data-testid="message">{view.message}</p>
    </main>
  );
}
