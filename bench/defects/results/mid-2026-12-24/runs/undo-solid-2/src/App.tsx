import { For, Show, createMemo, createSignal, onSettled } from 'solid-js';
import { createTaskModel } from './store';

export default function App() {
  const [version, setVersion] = createSignal(0);
  const model = createTaskModel(() => setVersion((n) => n + 1));
  const view = createMemo(() => {
    version();
    return model.view();
  });
  const byId = createMemo(() => new Map(view().rows.map((task) => [task.id, task])));
  const ids = createMemo(() => view().rows.map((task) => task.id));
  const doneCount = createMemo(() => view().rows.filter((task) => task.done).length);

  // The open editors and what was typed in each, kept apart from the rows: a row can go and come back.
  const [drafts, setDrafts] = createSignal<ReadonlyMap<number, string>>(new Map());
  const setDraft = (id: number, text: string) => setDrafts((old) => new Map(old).set(id, text));
  const close = (id: number) =>
    setDrafts((old) => {
      const next = new Map(old);
      next.delete(id);
      return next;
    });
  const save = (id: number, text: string) => {
    close(id);
    model.rename(id, text);
  };

  onSettled(() => {
    model.load();
  });

  const Row = (props: { id: number }) => {
    const task = () => byId().get(props.id);
    return (
      <li>
        <span data-testid="task">{`${task()?.title ?? ''}${task()?.done ? ' (done)' : ''}`}</span>
        <input
          type="checkbox"
          data-testid="done"
          checked={task()?.done ?? false}
          onClick={() => model.toggle(props.id)}
        />
        <button type="button" data-testid="edit" onClick={() => {
          const current = task();
          if (current && !drafts().has(props.id)) setDraft(props.id, current.title);
        }}>
          edit
        </button>
        <button type="button" data-testid="delete" onClick={() => model.remove(props.id)}>
          delete
        </button>
        <Show when={drafts().has(props.id)}>
          <input
            data-testid="title-input"
            value={drafts().get(props.id) ?? ''}
            onInput={(event) => setDraft(props.id, event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.isComposing) return;
              if (event.key === 'Enter') save(props.id, event.currentTarget.value);
              if (event.key === 'Escape') close(props.id);
            }}
          />
          <button type="button" data-testid="save" onClick={() => save(props.id, drafts().get(props.id) ?? '')}>
            save
          </button>
          <button type="button" data-testid="cancel" onClick={() => close(props.id)}>
            cancel
          </button>
        </Show>
      </li>
    );
  };

  return (
    <main>
      <button type="button" data-testid="undo" disabled={view().undoCount === 0} onClick={() => model.undo()}>
        {`Undo (${view().undoCount})`}
      </button>
      <p data-testid="saving">{view().saving ? 'saving' : ''}</p>
      <p data-testid="message">{view().message}</p>
      <p data-testid="count">{`${doneCount()} of ${ids().length} done`}</p>
      <div data-testid="tasks">
        <Show
          when={view().loaded}
          fallback={
            <Show when={view().loadError !== null} fallback={<p>loading tasks</p>}>
              <p>tasks error: {view().loadError}</p>
              <button type="button" data-testid="retry" onClick={() => model.load()}>
                retry
              </button>
            </Show>
          }
        >
          <Show when={ids().length > 0} fallback={<p>no tasks</p>}>
            <ul>
              <For each={ids()}>{(id) => <Row id={id} />}</For>
            </ul>
          </Show>
        </Show>
      </div>
    </main>
  );
}
