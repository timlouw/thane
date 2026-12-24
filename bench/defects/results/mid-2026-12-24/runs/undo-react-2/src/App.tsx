import { useEffect, useState, useSyncExternalStore } from 'react';
import type { Task } from './api.js';
import { createStore } from './store';

type RowProps = {
  task: Task;
  /** what the editor holds, or undefined when it is closed */
  draft: string | undefined;
  onToggle: () => void;
  onDelete: () => void;
  onEdit: () => void;
  onDraft: (text: string) => void;
  onSave: () => void;
  onCancel: () => void;
};

function Row({ task, draft, onToggle, onDelete, onEdit, onDraft, onSave, onCancel }: RowProps) {
  return (
    <li>
      <span data-testid="task">
        {task.title}
        {task.done ? ' (done)' : ''}
      </span>
      <input type="checkbox" data-testid="done" aria-label={`done: ${task.title}`} checked={task.done} onChange={onToggle} />
      <button type="button" data-testid="edit" onClick={onEdit}>
        edit
      </button>
      <button type="button" data-testid="delete" onClick={onDelete}>
        delete
      </button>
      {draft !== undefined && (
        <span>
          <input
            data-testid="title-input"
            aria-label="title"
            value={draft}
            onChange={(event) => onDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === 'Enter') onSave();
              else if (event.key === 'Escape') onCancel();
            }}
          />
          <button type="button" data-testid="save" onClick={onSave}>
            save
          </button>
          <button type="button" data-testid="cancel" onClick={onCancel}>
            cancel
          </button>
        </span>
      )}
    </li>
  );
}

export default function App() {
  const [store] = useState(createStore);
  const { phase, loadError, rows, undoCount, saving, message } = useSyncExternalStore(store.subscribe, store.getSnapshot);
  // Held here, not in the row, so a deleted row that comes back still has its editor.
  const [drafts, setDrafts] = useState<ReadonlyMap<number, string>>(new Map());

  useEffect(() => store.start(), [store]);

  const setDraft = (id: number, text: string | undefined) =>
    setDrafts((old) => {
      const next = new Map(old);
      if (text === undefined) next.delete(id);
      else next.set(id, text);
      return next;
    });

  return (
    <main>
      <h1>Tasks</h1>
      <button type="button" data-testid="undo" disabled={undoCount === 0} onClick={store.undo}>
        Undo ({undoCount})
      </button>
      <p data-testid="count">
        {rows.filter((task) => task.done).length} of {rows.length} done
      </p>
      <p data-testid="saving">{saving ? 'saving' : ''}</p>
      <p data-testid="message" role="status">
        {message}
      </p>
      <div data-testid="tasks">
        {phase === 'loading' && <p>loading tasks</p>}
        {phase === 'failed' && (
          <>
            <p>tasks error: {loadError}</p>
            <button type="button" data-testid="retry" onClick={store.retry}>
              retry
            </button>
          </>
        )}
        {phase === 'ready' && rows.length === 0 && <p>no tasks</p>}
        {rows.length > 0 && (
          <ul>
            {rows.map((task) => {
              const draft = drafts.get(task.id);
              return (
                <Row
                  key={task.id}
                  task={task}
                  draft={draft}
                  onToggle={() => store.toggle(task.id)}
                  onDelete={() => store.remove(task.id)}
                  // An open editor keeps what was typed into it.
                  onEdit={() => {
                    if (draft === undefined) setDraft(task.id, task.title);
                  }}
                  onDraft={(text) => setDraft(task.id, text)}
                  onSave={() => {
                    setDraft(task.id, undefined);
                    if (draft !== undefined) store.rename(task.id, draft);
                  }}
                  onCancel={() => setDraft(task.id, undefined)}
                />
              );
            })}
          </ul>
        )}
      </div>
    </main>
  );
}
