import { computed, defineComponent, html, repeat, signal, when } from 'thane';
import { message, reads, remove, rename, saving, shown, toggle, undo, undoable } from './tasks.store.js';

export const App = defineComponent(() => {
  // the open editors and what is typed in each; a row that leaves and comes back keeps its own
  const drafts = signal<Record<number, string>>({});
  const done = computed(() => shown().filter((task) => task.done).length);

  const write = (id: number, text: string) => drafts({ ...drafts(), [id]: text });
  const close = (id: number) => {
    const rest = { ...drafts() };
    delete rest[id];
    drafts(rest);
  };
  const commit = (id: number) => {
    const text = drafts()[id];
    if (text === undefined) return;
    close(id);
    rename(id, text);
  };

  return html`
    <button data-testid="undo" disabled=${undoable().length === 0} @click=${undo}>Undo (${undoable().length})</button>
    <p data-testid="saving">${saving() ? 'saving' : ''}</p>
    <p data-testid="message">${message()}</p>
    <p data-testid="count">${done()} of ${shown().length} done</p>
    <div data-testid="tasks">
      ${when(
        reads() === undefined,
        when(
          reads.loading(),
          html`<p>loading tasks</p>`,
          html`<div>
            <p>tasks error: ${reads.error()?.message}</p>
            <button data-testid="retry" @click=${reads.reload()}>retry</button>
          </div>`,
        ),
        html`
            <ul>
              ${repeat(
                shown(),
                (task) => html`
                  <li>
                    <span data-testid="task">${task.title}${task.done ? ' (done)' : ''}</span>
                    <input type="checkbox" data-testid="done" checked=${task.done} @change=${toggle(task.id)} />
                    <button data-testid="edit" @click=${write(task.id, drafts()[task.id] ?? task.title)}>edit</button>
                    <button data-testid="delete" @click=${remove(task.id)}>delete</button>
                    ${when(
                      drafts()[task.id] !== undefined,
                      html`<span>
                        <input
                          data-testid="title-input"
                          value=${drafts()[task.id] ?? ''}
                          @input=${(e) => write(task.id, (e.target as HTMLInputElement).value)}
                          @keydown.enter.prevent=${commit(task.id)}
                          @keydown.esc=${close(task.id)}
                        />
                        <button data-testid="save" @click=${commit(task.id)}>save</button>
                        <button data-testid="cancel" @click=${close(task.id)}>cancel</button>
                      </span>`,
                    )}
                  </li>
                `,
                { key: 'id', empty: html`<li>no tasks</li>` },
              )}
            </ul>
        `,
      )}
    </div>
  `;
});
