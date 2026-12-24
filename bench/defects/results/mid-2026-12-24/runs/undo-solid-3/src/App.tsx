import { For, Match, Show, Switch, createSignal, onSettled } from 'solid-js';
import { createModel, initialView } from './model';

export default function App() {
  const [view, setView] = createSignal(initialView);
  const [editing, setEditing] = createSignal<ReadonlySet<number>>(new Set<number>());
  // What each open editor holds. It outlives the row, which a delete can take away and bring back.
  const drafts = new Map<number, string>();
  const model = createModel((next) => setView(next));
  onSettled(() => model.start());

  const loadError = () => {
    const load = view().load;
    return load.state === 'error' ? load.message : '';
  };
  const count = () => `${view().rows.filter((task) => task.done).length} of ${view().rows.length} done`;

  const open = (id: number, title: string) => {
    if (drafts.has(id)) return;
    drafts.set(id, title);
    setEditing((ids) => new Set(ids).add(id));
  };
  const close = (id: number) => {
    drafts.delete(id);
    setEditing((ids) => new Set([...ids].filter((other) => other !== id)));
  };
  const submit = (id: number) => {
    const draft = drafts.get(id);
    if (draft === undefined) return;
    close(id);
    model.rename(id, draft);
  };

  return (
    <main>
      <button data-testid="undo" disabled={view().undoable === 0} onClick={() => model.undo()}>
        {`Undo (${view().undoable})`}
      </button>
      <p data-testid="saving">{view().saving ? 'saving' : ''}</p>
      <p data-testid="message">{view().message}</p>
      <p data-testid="count">{count()}</p>
      <div data-testid="tasks">
        <Switch>
          <Match when={view().load.state === 'loading'}>loading tasks</Match>
          <Match when={view().load.state === 'error'}>
            <p>{`tasks error: ${loadError()}`}</p>
            <button data-testid="retry" onClick={() => model.retry()}>
              retry
            </button>
          </Match>
          <Match when={view().load.state === 'ready'}>
            <ul>
              <For each={view().rows} keyed={(task) => task.id} fallback={<li>no tasks</li>}>
                {(task) => (
                  <li>
                    <span data-testid="task">{`${task().title}${task().done ? ' (done)' : ''}`}</span>
                    <input
                      type="checkbox"
                      data-testid="done"
                      checked={task().done}
                      onClick={() => model.toggle(task().id)}
                    />
                    <button data-testid="edit" onClick={() => open(task().id, task().title)}>
                      edit
                    </button>
                    <button data-testid="delete" onClick={() => model.remove(task().id)}>
                      delete
                    </button>
                    <Show when={editing().has(task().id)}>
                      <input
                        data-testid="title-input"
                        ref={(el) => {
                          el.value = drafts.get(task().id) ?? '';
                        }}
                        onInput={(event) => drafts.set(task().id, event.currentTarget.value)}
                        onKeyDown={(event) => {
                          if (event.isComposing) return;
                          if (event.key === 'Enter') submit(task().id);
                          else if (event.key === 'Escape') close(task().id);
                        }}
                      />
                      <button data-testid="save" onClick={() => submit(task().id)}>
                        save
                      </button>
                      <button data-testid="cancel" onClick={() => close(task().id)}>
                        cancel
                      </button>
                    </Show>
                  </li>
                )}
              </For>
            </ul>
          </Match>
        </Switch>
      </div>
    </main>
  );
}
