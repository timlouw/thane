import { defineComponent, html, repeat, signal, when } from 'thane';
import { createTasks } from './tasks.store.js';

export const App = defineComponent(() => {
  const tasks = createTasks();
  // The open editors: the title each one holds, by task id. What is typed is kept beside the signal, so typing
  // does not draw the page again
  const editing = signal<Record<number, string>>({});
  const typed = new Map<number, string>();

  const open = (id: number) => {
    const current = tasks.shownTask(id);
    if (!current) return;
    typed.set(id, current.title);
    editing({ ...editing(), [id]: current.title });
  };
  const close = (id: number) => {
    typed.delete(id);
    const rest = { ...editing() };
    delete rest[id];
    editing(rest);
  };
  const saveEdit = (id: number) => {
    const title = typed.get(id) ?? '';
    close(id);
    tasks.rename(id, title);
  };

  return {
    template: html`
      <main>
        <h1>Tasks</h1>
        <p>
          <button data-testid="undo" disabled=${tasks.undoable() === 0} @click=${tasks.undo}>Undo (${tasks.undoable()})</button>
          <span data-testid="saving">${tasks.saving()}</span>
        </p>
        <p data-testid="message">${tasks.message()}</p>
        <p data-testid="count">${tasks.doneCount()} of ${tasks.shown().length} done</p>
        <div data-testid="tasks">
          ${when(
            tasks.listing,
            html`
              <ul>
                ${repeat(
                  tasks.shown(),
                  (task) => html`
                    <li>
                      <span data-testid="task">${task.title}${task.done ? ' (done)' : ''}</span>
                      <input
                        type="checkbox"
                        data-testid="done"
                        checked=${task.done}
                        @change=${(e: Event) => tasks.toggleDone(task.id, (e.target as HTMLInputElement).checked)}
                      />
                      <button data-testid="edit" @click=${() => open(task.id)}>edit</button>
                      <button data-testid="delete" @click=${() => tasks.remove(task.id)}>delete</button>
                      ${when(
                        editing()[task.id] !== undefined,
                        html`
                          <input
                            data-testid="title-input"
                            value=${editing()[task.id]}
                            @input=${(e: Event) => typed.set(task.id, (e.target as HTMLInputElement).value)}
                            @keydown.enter=${() => saveEdit(task.id)}
                            @keydown.esc=${() => close(task.id)}
                          />
                          <button data-testid="save" @click=${() => saveEdit(task.id)}>save</button>
                          <button data-testid="cancel" @click=${() => close(task.id)}>cancel</button>
                        `,
                      )}
                    </li>
                  `,
                  { key: 'id', empty: html`<li>no tasks</li>` },
                )}
              </ul>
            `,
            {
              loading: html`<p>loading tasks</p>`,
              failed: html`
                <p>tasks error: ${tasks.failure()}</p>
                <button data-testid="retry" @click=${() => tasks.listing.reload()}>retry</button>
              `,
            },
          )}
        </div>
      </main>
    `,
  };
});
