import { defineComponent, html, repeat, when } from 'thane';
import {
  cancel,
  commit,
  doneCount,
  drafts,
  edit,
  load,
  loadMessage,
  loadStatus,
  message,
  remove,
  rows,
  saving,
  toggle,
  typeDraft,
  undo,
  undoCount,
} from './tasks.store.js';

export const App = defineComponent(() => {
  load(false);
  const retry = () => load(false);
  const empty = html`<li>no tasks</li>`;
  return html`
    <div>
      <button data-testid="undo" disabled=${undoCount() === 0} @click=${undo}>Undo (${undoCount()})</button>
      <span data-testid="saving">${saving() ? 'saving' : ''}</span>
      <span data-testid="count">${doneCount()} of ${rows().length} done</span>
      <p data-testid="message">${message()}</p>
    </div>
    <div data-testid="tasks">
      ${when(
        loadStatus() === 'ready',
        html`
          <ul>
            ${repeat(
              rows(),
              (row) => html`
                <li>
                  <span data-testid="task">${row.title + (row.done ? ' (done)' : '')}</span>
                  <input type="checkbox" data-testid="done" checked=${row.done} @click=${() => toggle(row.id)} />
                  <button data-testid="edit" @click=${() => edit(row.id)}>edit</button>
                  <button data-testid="delete" @click=${() => remove(row.id)}>delete</button>
                  ${when(
                    drafts()[row.id] !== undefined,
                    html`
                      <input
                        data-testid="title-input"
                        value=${drafts()[row.id] ?? ''}
                        @input=${(e: Event) => typeDraft(row.id, (e.target as HTMLInputElement).value)}
                        @keydown.enter=${() => commit(row.id)}
                        @keydown.esc=${() => cancel(row.id)}
                      />
                      <button data-testid="save" @click=${() => commit(row.id)}>save</button>
                      <button data-testid="cancel" @click=${() => cancel(row.id)}>cancel</button>
                    `,
                  )}
                </li>
              `,
              { key: 'id', empty },
            )}
          </ul>
        `,
        when(
          loadStatus() === 'error',
          html`
            <div>
              <span>tasks error: ${loadMessage()}</span>
              <button data-testid="retry" @click=${retry}>retry</button>
            </div>
          `,
          html`<span>loading tasks</span>`,
        ),
      )}
    </div>
  `;
});
