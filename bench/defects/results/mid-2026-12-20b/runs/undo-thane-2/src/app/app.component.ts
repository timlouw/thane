import { defineComponent, html, repeat, when } from 'thane';
import {
  cancel,
  commit,
  doneCount,
  drafts,
  edit,
  load,
  loadError,
  message,
  remove,
  saving,
  shown,
  status,
  toggle,
  typing,
  undo,
  undoCount,
} from './tasks.store.js';

load();

export const App = defineComponent(() => {
  const empty = html`<li>no tasks</li>`;
  return html`
    <div data-testid="tasks">
      ${when(status() === 'loading', html`<p>loading tasks</p>`)}
      ${when(
        status() === 'error',
        html`<p><span>tasks error: ${loadError()}</span> <button data-testid="retry" @click=${load()}>retry</button></p>`,
      )}
      ${when(
        status() === 'ready',
        html`
          <ul>
            ${repeat(
              shown(),
              (row) => html`
                <li>
                  <span data-testid="task">${row.done ? `${row.title} (done)` : row.title}</span>
                  <input type="checkbox" data-testid="done" checked=${row.done} @click=${toggle(row.id)} />
                  <button data-testid="edit" @click=${edit(row.id)}>edit</button>
                  <button data-testid="delete" @click=${remove(row.id)}>delete</button>
                  ${when(
                    drafts()[row.id] !== undefined,
                    html`
                      <input
                        data-testid="title-input"
                        value=${drafts()[row.id] ?? ''}
                        @input=${(e: Event) => typing(row.id, (e.target as HTMLInputElement).value)}
                        @keydown.enter=${commit(row.id)}
                        @keydown.esc=${cancel(row.id)}
                      />
                      <button data-testid="save" @click=${commit(row.id)}>save</button>
                      <button data-testid="cancel" @click=${cancel(row.id)}>cancel</button>
                    `,
                  )}
                </li>
              `,
              { key: 'id', empty },
            )}
          </ul>
        `,
      )}
    </div>
    <p data-testid="count">${doneCount()} of ${shown().length} done</p>
    <button data-testid="undo" disabled=${undoCount() === 0} @click=${undo()}>Undo (${undoCount()})</button>
    <p data-testid="saving">${saving() ? 'saving' : ''}</p>
    <p data-testid="message">${message()}</p>
  `;
});
