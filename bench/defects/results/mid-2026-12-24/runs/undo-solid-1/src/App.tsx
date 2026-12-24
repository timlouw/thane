import { createSignal, For, Match, onSettled, Show, Switch } from 'solid-js';
import { createModel, initialView } from './model';

export default function App() {
  const [view, setView] = createSignal(initialView);
  const model = createModel((next) => {
    setView(next);
  });
  onSettled(() => {
    model.load();
  });

  const count = () => `${view().rows.filter((row) => row.done).length} of ${view().rows.length} done`;

  return (
    <main>
      <button data-testid="undo" disabled={view().undo === 0} onClick={() => model.undo()}>
        {`Undo (${view().undo})`}
      </button>
      <p data-testid="saving">{view().saving ? 'saving' : ''}</p>
      <p data-testid="message">{view().message}</p>
      <p data-testid="count">{count()}</p>
      <div data-testid="tasks">
        <Switch>
          <Match when={view().status === 'loading'}>loading tasks</Match>
          <Match when={view().status === 'error'}>
            <p>{`tasks error: ${view().error}`}</p>
            <button data-testid="retry" onClick={() => model.retry()}>
              retry
            </button>
          </Match>
          <Match when={view().status === 'ready'}>
            <Show when={view().rows.length > 0} fallback={<p>no tasks</p>}>
              <ul>
                <For each={view().rows} keyed={(row) => row.id}>
                  {(row) => (
                    <li>
                      <span data-testid="task">{`${row().title}${row().done ? ' (done)' : ''}`}</span>
                      <input
                        type="checkbox"
                        data-testid="done"
                        checked={row().done}
                        onClick={() => model.toggle(row().id)}
                      />
                      <button data-testid="edit" onClick={() => model.edit(row().id)}>
                        edit
                      </button>
                      <button data-testid="delete" onClick={() => model.remove(row().id)}>
                        delete
                      </button>
                      <Show when={row().draft !== null}>
                        <input
                          data-testid="title-input"
                          value={row().draft ?? ''}
                          onInput={(event) => model.type(row().id, event.currentTarget.value)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') model.save(row().id);
                            else if (event.key === 'Escape') model.cancel(row().id);
                          }}
                        />
                        <button data-testid="save" onClick={() => model.save(row().id)}>
                          save
                        </button>
                        <button data-testid="cancel" onClick={() => model.cancel(row().id)}>
                          cancel
                        </button>
                      </Show>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </Match>
        </Switch>
      </div>
    </main>
  );
}
