import { computed, defineComponent, html, repeat, signal, when, type Signal } from 'thane';
import { loaded, message, remove, rename, saving, shown, toggle, undo, undoable } from './tasks.store.js';
import styles from './app.component.css';

type Editor = { draft: Signal<string> };

export const App = defineComponent(() => {
  // The open editors, by task id
  const editors = signal<Record<number, Editor | undefined>>({});
  const done = computed(() => shown().filter((task) => task.done).length);

  const open = (id: number) => {
    const task = shown().find((other) => other.id === id);
    if (task && !editors()[id]) editors({ ...editors(), [id]: { draft: signal(task.title) } });
  };
  const close = (id: number) => editors({ ...editors(), [id]: undefined });
  const commit = (id: number) => {
    const editor = editors()[id];
    if (!editor) return;
    close(id);
    rename(id, editor.draft().trim());
  };

  return {
    template: html`
      <button data-testid="undo" disabled=${undoable().length === 0} @click=${undo()}>
        Undo (${undoable().length})
      </button>
      <p data-testid="saving">${saving() ? 'saving' : ''}</p>
      <p data-testid="message">${message()}</p>
      <p data-testid="count">${done()} of ${shown().length} done</p>
      <div data-testid="tasks">
        ${when(
          loaded(),
          html`
            <ul>
              ${repeat(
                shown(),
                (task) => html`
                  <li>
                    <span data-testid="task">${task.done ? `${task.title} (done)` : task.title}</span>
                    <input type="checkbox" data-testid="done" checked=${task.done} @change=${toggle(task.id)} />
                    <button data-testid="edit" @click=${open(task.id)}>edit</button>
                    <button data-testid="delete" @click=${remove(task.id)}>delete</button>
                    ${when(
                      editors()[task.id],
                      (editor) => html`
                        <input
                          data-testid="title-input"
                          bind:value=${editor.draft}
                          @keydown.enter.prevent=${commit(task.id)}
                          @keydown.esc.prevent=${close(task.id)}
                        />
                        <button data-testid="save" @click=${commit(task.id)}>save</button>
                        <button data-testid="cancel" @click=${close(task.id)}>cancel</button>
                      `,
                    )}
                  </li>
                `,
                { key: 'id', empty: html`<li>no tasks</li>` },
              )}
            </ul>
          `,
          when(
            loaded.loading(),
            html`<p>loading tasks</p>`,
            html`
              <p>tasks error: ${loaded.error()?.message}</p>
              <button data-testid="retry" @click=${loaded.reload()}>retry</button>
            `,
          ),
        )}
      </div>
    `,
    styles,
  };
});
