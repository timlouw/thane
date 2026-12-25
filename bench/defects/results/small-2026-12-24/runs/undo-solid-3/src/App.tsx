import { For, Show, createMemo, createSignal, onSettled } from 'solid-js';
import { TaskModel } from './model';

export default function App() {
  const model = new TaskModel();
  const [rev, setRev] = createSignal(0);
  model.subscribe(() => setRev((n) => n + 1));
  const view = createMemo(() => {
    rev();
    return model.view();
  });

  // The title being typed in the open editor, and the task whose editor is open
  const [editing, setEditing] = createSignal<number | null>(null);
  const [draft, setDraft] = createSignal('');

  onSettled(() => {
    model.start();
  });

  const edit = (id: number) => {
    setDraft(model.titleOf(id));
    setEditing(id);
  };
  const save = (id: number) => {
    model.rename(id, draft());
    setEditing(null);
  };
  const cancel = () => {
    setEditing(null);
  };

  return (
    <main>
      <h1>Tasks</h1>
      <Show when={view().load === 'loading'}>
        <p data-testid="tasks">loading tasks</p>
      </Show>
      <Show when={view().load === 'error'}>
        <p data-testid="tasks">{`tasks error: ${view().loadError}`}</p>
        <button data-testid="retry" onClick={() => model.retry()}>
          retry
        </button>
      </Show>
      <Show when={view().load === 'ok' && view().rows.length === 0}>
        <p data-testid="tasks">no tasks</p>
      </Show>
      <Show when={view().rows.length > 0}>
        <ul data-testid="tasks">
          <For each={view().rows} keyed={(row) => row.id}>
            {(row) => (
              <li>
                <span data-testid="task">
                  {row().title}
                  {row().done ? ' (done)' : ''}
                </span>
                <input
                  type="checkbox"
                  data-testid="done"
                  checked={row().done}
                  onChange={() => model.toggle(row().id)}
                />
                <button data-testid="edit" onClick={() => edit(row().id)}>
                  edit
                </button>
                <button data-testid="delete" onClick={() => model.remove(row().id)}>
                  delete
                </button>
                <Show when={editing() === row().id}>
                  <span>
                    <input
                      data-testid="title-input"
                      value={draft()}
                      onInput={(e) => setDraft(e.currentTarget.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') save(row().id);
                        if (e.key === 'Escape') cancel();
                      }}
                    />
                    <button data-testid="save" onClick={() => save(row().id)}>
                      save
                    </button>
                    <button data-testid="cancel" onClick={cancel}>
                      cancel
                    </button>
                  </span>
                </Show>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <p data-testid="count">{view().count}</p>
      <button data-testid="undo" disabled={view().undo === 0} onClick={() => model.undo()}>
        {`Undo (${view().undo})`}
      </button>
      <p data-testid="saving">{view().saving ? 'saving' : ''}</p>
      <p data-testid="message">{view().message}</p>
    </main>
  );
}
