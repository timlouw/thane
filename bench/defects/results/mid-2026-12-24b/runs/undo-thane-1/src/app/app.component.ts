import { computed, defineComponent, html, repeat, signal, when } from 'thane';
import { message, remove, rename, save, saving, server, shown, toggle, undo, undoable } from './tasks.store.js';

export const App = defineComponent(() => {
  // The open editors by task id, with what was typed: kept here so that nothing else closes or changes one
  const drafts = signal<Record<number, string>>({});
  const type = (id: number, text: string) => drafts({ ...drafts(), [id]: text });
  const open = (id: number, title: string) => {
    if (drafts()[id] === undefined) type(id, title);
  };
  const close = (id: number) => {
    const { [id]: _closed, ...rest } = drafts();
    drafts(rest);
  };
  const commit = (id: number) => {
    const text = drafts()[id];
    if (text === undefined) return;
    close(id);
    rename(id, text);
  };
  const done = computed(() => shown().filter((task) => task.done).length);

  return html`
    <div data-testid="tasks">
      ${when(
        server.loading() && !server(),
        html`<p>loading tasks</p>`,
        html`
          <div>
            ${when(
              server,
              html`
                <ul>
                  ${repeat(
                    shown(),
                    (task) => html`
                      <li>
                        <span data-testid="task">${task.title}${task.done ? ' (done)' : ''}</span>
                        <input data-testid="done" type="checkbox" checked=${task.done} @click=${toggle(task.id)} />
                        <button data-testid="edit" @click=${open(task.id, task.title)}>edit</button>
                        <button data-testid="delete" @click=${remove(task.id)}>delete</button>
                        ${when(
                          drafts()[task.id] !== undefined,
                          html`
                            <span>
                              <input
                                data-testid="title-input"
                                value=${drafts()[task.id] ?? ''}
                                @input=${(e) => type(task.id, (e.target as HTMLInputElement).value)}
                                @keydown.enter.prevent=${commit(task.id)}
                                @keydown.esc=${close(task.id)}
                              />
                              <button data-testid="save" @click=${commit(task.id)}>save</button>
                              <button data-testid="cancel" @click=${close(task.id)}>cancel</button>
                            </span>
                          `,
                        )}
                      </li>
                    `,
                    { key: 'id' },
                  )}
                </ul>
                ${when(shown().length === 0, html`<p>no tasks</p>`)}
              `,
              {
                failed: html`
                  <div>
                    <p>tasks error: ${server.error()?.message}</p>
                    <button data-testid="retry" @click=${server.reload()}>retry</button>
                  </div>
                `,
              },
            )}
          </div>
        `,
      )}
    </div>
    <button data-testid="undo" disabled=${undoable().length === 0} @click=${undo()}>Undo (${undoable().length})</button>
    <p data-testid="saving">${saving() ? 'saving' : ''}</p>
    <p data-testid="message">${message() || (save.error()?.message ?? '')}</p>
    <p data-testid="count">${done()} of ${shown().length} done</p>
  `;
});
