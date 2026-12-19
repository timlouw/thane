import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Store, apply, undoStack } from './store';

export default function App() {
  const [store] = useState(() => new Store());
  const s = useSyncExternalStore(store.subscribe, store.getState);
  const [drafts, setDrafts] = useState<Record<number, string>>({});

  useEffect(() => {
    store.start();
  }, [store]);

  const rows = useMemo(() => (s.phase === 'ready' ? apply(s.base, s.ops) : []), [s.phase, s.base, s.ops]);
  const saving = s.ops.some((o) => o.status === 'air');
  const undoCount = undoStack(s.log).length;
  const done = rows.filter((r) => r.done).length;

  const closeEditor = (id: number) =>
    setDrafts((d) => {
      const n = { ...d };
      delete n[id];
      return n;
    });

  let body;
  if (s.phase === 'loading') body = 'loading tasks';
  else if (s.phase === 'error') body = `tasks error: ${s.error}`;
  else if (rows.length === 0) body = 'no tasks';
  else
    body = (
      <ul>
        {rows.map((r) => {
          const draft = drafts[r.id];
          const save = () => {
            const t = (draft ?? '').trim();
            closeEditor(r.id);
            if (t !== '' && t !== r.title) store.rename(r.id, t);
          };
          return (
            <li key={r.id}>
              <span data-testid="task">{r.done ? `${r.title} (done)` : r.title}</span>
              <input
                type="checkbox"
                data-testid="done"
                checked={r.done}
                onChange={() => store.toggle(r.id)}
              />
              <button data-testid="edit" onClick={() => setDrafts((d) => ({ ...d, [r.id]: r.title }))}>
                edit
              </button>
              <button data-testid="delete" onClick={() => store.remove(r.id)}>
                delete
              </button>
              {draft !== undefined && (
                <span>
                  <input
                    data-testid="title-input"
                    value={draft}
                    onChange={(e) => {
                      const v = e.target.value;
                      setDrafts((d) => ({ ...d, [r.id]: v }));
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') save();
                      else if (e.key === 'Escape') closeEditor(r.id);
                    }}
                  />
                  <button data-testid="save" onClick={save}>
                    save
                  </button>
                  <button data-testid="cancel" onClick={() => closeEditor(r.id)}>
                    cancel
                  </button>
                </span>
              )}
            </li>
          );
        })}
      </ul>
    );

  return (
    <div>
      <div data-testid="tasks">{body}</div>
      {s.phase === 'error' && (
        <button data-testid="retry" onClick={store.load}>
          retry
        </button>
      )}
      <button data-testid="undo" disabled={undoCount === 0} onClick={store.undo}>
        {`Undo (${undoCount})`}
      </button>
      <div data-testid="saving">{saving ? 'saving' : ''}</div>
      <div data-testid="message">{s.message}</div>
      <div data-testid="count">{`${done} of ${rows.length} done`}</div>
    </div>
  );
}
