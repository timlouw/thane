import { defineComponent, html, repeat, signal, when } from 'thane';
import { doneCount, message, remove, rename, rows, saving, tasks, toggle, undo, undoCount } from './tasks.store.js';

export const App = defineComponent(() => {
  // The open editors and what was typed into each: kept here, so a row that leaves and comes back keeps it
  const drafts = signal<Record<number, string>>({});
  const write = (id: number, text: string) => drafts({ ...drafts(), [id]: text });
  const close = (id: number) => {
    const { [id]: _closed, ...rest } = drafts();
    drafts(rest);
  };
  const open = (id: number) => {
    const row = rows().find((r) => r.id === id);
    if (row && drafts()[id] === undefined) write(id, row.title);
  };
  const submit = (id: number) => {
    const typed = drafts()[id];
    if (typed === undefined) return;
    close(id);
    rename(id, typed);
  };

  return {
    template: html`
      <button data-testid="undo" disabled=${undoCount() === 0} @click=${undo()}>Undo (${undoCount()})</button>
      <p data-testid="saving">${saving() ? 'saving' : ''}</p>
      <p data-testid="message">${message()}</p>
      <p data-testid="count">${doneCount()} of ${rows().length} done</p>
      <div data-testid="tasks">
        ${when(
          tasks,
          html`
            <ul>
              ${repeat(
                rows(),
                (row) => html`
                  <li>
                    <span data-testid="task">${row.title}${row.done ? ' (done)' : ''}</span>
                    <input type="checkbox" data-testid="done" checked=${row.done} @click=${toggle(row.id)} />
                    <button data-testid="edit" @click=${open(row.id)}>edit</button>
                    <button data-testid="delete" @click=${remove(row.id)}>delete</button>
                    ${when(
                      drafts()[row.id] !== undefined,
                      html`<span>
                        <input
                          data-testid="title-input"
                          value=${drafts()[row.id] ?? ''}
                          @input=${(e) => write(row.id, (e.target as HTMLInputElement).value)}
                          @keydown.enter.prevent=${submit(row.id)}
                          @keydown.esc=${close(row.id)}
                        />
                        <button data-testid="save" @click=${submit(row.id)}>save</button>
                        <button data-testid="cancel" @click=${close(row.id)}>cancel</button>
                      </span>`,
                    )}
                  </li>
                `,
                { key: 'id', empty: html`<li>no tasks</li>` },
              )}
            </ul>
          `,
          {
            loading: html`<p>loading tasks</p>`,
            failed: html`<div>
              <p>tasks error: ${tasks.error()?.message}</p>
              <button data-testid="retry" @click=${tasks.reload()}>retry</button>
            </div>`,
          },
        )}
      </div>
    `,
  };
});
