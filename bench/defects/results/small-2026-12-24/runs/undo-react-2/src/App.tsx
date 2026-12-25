import { useEffect, useState, useSyncExternalStore } from 'react';
import { createTaskStore } from './taskStore';

type Editor = { id: number; text: string };

export default function App() {
  const [store] = useState(createTaskStore);
  const view = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const [editor, setEditor] = useState<Editor | null>(null);

  useEffect(() => {
    store.start();
  }, [store]);

  const closeEditor = () => setEditor(null);
  const save = () => {
    if (editor) store.rename(editor.id, editor.text);
    setEditor(null);
  };

  return (
    <main>
      <h1>Tasks</h1>
      <div>
        <button data-testid="undo" disabled={view.undoCount === 0} onClick={store.undo}>
          {`Undo (${view.undoCount})`}
        </button>
        <span data-testid="saving">{view.saving ? 'saving' : ''}</span>
        <span data-testid="count">{view.count}</span>
      </div>
      <p data-testid="message">{view.message}</p>
      <section data-testid="tasks">
        {view.phase === 'loading' && <p>loading tasks</p>}
        {view.phase === 'failed' && (
          <>
            <p>{view.failure}</p>
            <button data-testid="retry" onClick={store.retry}>
              retry
            </button>
          </>
        )}
        {view.phase === 'loaded' && view.rows.length === 0 && <p>no tasks</p>}
        {view.phase === 'loaded' && view.rows.length > 0 && (
          <ul>
            {view.rows.map((row) => (
              <li key={row.id}>
                <span data-testid="task">{row.done ? `${row.title} (done)` : row.title}</span>
                <input
                  type="checkbox"
                  data-testid="done"
                  checked={row.done}
                  onChange={() => store.toggle(row.id)}
                />
                <button data-testid="edit" onClick={() => setEditor({ id: row.id, text: row.title })}>
                  edit
                </button>
                <button
                  data-testid="delete"
                  onClick={() => {
                    if (editor?.id === row.id) closeEditor();
                    store.remove(row.id);
                  }}
                >
                  delete
                </button>
                {editor?.id === row.id && (
                  <span>
                    <input
                      data-testid="title-input"
                      value={editor.text}
                      onChange={(event) => setEditor({ id: row.id, text: event.target.value })}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') save();
                        else if (event.key === 'Escape') closeEditor();
                      }}
                    />
                    <button data-testid="save" onClick={save}>
                      save
                    </button>
                    <button data-testid="cancel" onClick={closeEditor}>
                      cancel
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
