import { defineComponent, html, repeat, signal, when, type Signal } from 'thane';
import { first, message, remove, rename, rows, saving, toggle, undo, undoable } from './tasks.store.js';

export const App = defineComponent(() => {
  // What each open editor holds. It outlives its row, so a row that comes back still has its editor
  const editors = signal<ReadonlyMap<number, Signal<string>>>(new Map());

  const edit = (id: number, title: string) => {
    if (!editors().has(id)) editors(new Map(editors()).set(id, signal(title)));
  };
  const close = (id: number) => {
    const next = new Map(editors());
    next.delete(id);
    editors(next);
  };
  const submit = (id: number) => {
    const draft = editors().get(id);
    if (!draft) return;
    const title = draft();
    close(id);
    rename(id, title);
  };
  const draftOf = (id: number) => editors().get(id) ?? signal('');

  return html`
    <div data-testid="tasks">
      ${when(
        first.loading(),
        html`<p>loading tasks</p>`,
        when(
          first,
          html`
            <ul>
              ${repeat(
                rows(),
                (task) => html`
                  <li>
                    <span data-testid="task">${task.done ? `${task.title} (done)` : task.title}</span>
                    <input type="checkbox" data-testid="done" checked=${task.done} @click=${toggle(task.id)} />
                    <button data-testid="edit" @click=${edit(task.id, task.title)}>edit</button>
                    <button data-testid="delete" @click=${remove(task.id)}>delete</button>
                    ${when(
                      editors().has(task.id),
                      html`
                        <span>
                          <input
                            data-testid="title-input"
                            bind:value=${draftOf(task.id)}
                            @keydown.enter.prevent=${submit(task.id)}
                            @keydown.esc.prevent=${close(task.id)}
                          />
                          <button data-testid="save" @click=${submit(task.id)}>save</button>
                          <button data-testid="cancel" @click=${close(task.id)}>cancel</button>
                        </span>
                      `,
                    )}
                  </li>
                `,
                { key: 'id', empty: html`<li>no tasks</li>` },
              )}
            </ul>
          `,
          {
            failed: html`
              <p>tasks error: ${first.error()?.message}</p>
              <button data-testid="retry" @click=${first.reload()}>retry</button>
            `,
          },
        ),
      )}
    </div>
    <button data-testid="undo" disabled=${undoable() === 0} @click=${undo()}>Undo (${undoable()})</button>
    <p data-testid="saving">${saving() ? 'saving' : ''}</p>
    <p data-testid="message">${message()}</p>
    <p data-testid="count">${rows().filter((task) => task.done).length} of ${rows().length} done</p>
  `;
});
