import { defineComponent, html, repeat, when } from 'thane';
import {
  cancel, count, drafts, edit, errorText, load, message, remove, rows, save, saving, setDraft, state, toggle, undo,
  undoCount, undoLabel,
} from './tasks.store.js';

export const App = defineComponent(() => {
  load();
  return html`
    <h1>Tasks</h1>
    <p data-testid="count">${count()}</p>
    <p data-testid="saving">${saving()}</p>
    <p data-testid="message">${message()}</p>
    <button data-testid="undo" disabled=${undoCount() === 0} @click=${undo}>${undoLabel()}</button>
    <div data-testid="tasks">
      ${when(
        state() === 'loading',
        html`<p>loading tasks</p>`,
        when(
          state() === 'error',
          html`<div><p>tasks error: ${errorText()}</p><button data-testid="retry" @click=${load}>retry</button></div>`,
          when(
            rows().length === 0,
            html`<p>no tasks</p>`,
            html`<ul>
              ${repeat(
                rows(),
                (todo) => html`<li>
                  <span data-testid="task">${todo.label}</span>
                  <input type="checkbox" data-testid="done" checked=${todo.done} @click=${toggle(todo.id)} />
                  <button data-testid="edit" @click=${edit(todo.id)}>edit</button>
                  <button data-testid="delete" @click=${remove(todo.id)}>delete</button>
                  ${when(
                    drafts()[todo.id] !== undefined,
                    html`<span>
                      <input
                        data-testid="title-input"
                        value=${drafts()[todo.id] ?? ''}
                        @input=${(e) => setDraft(todo.id, (e.target as HTMLInputElement).value)}
                        @keydown.enter=${save(todo.id)}
                        @keydown.esc=${cancel(todo.id)}
                      />
                      <button data-testid="save" @click=${save(todo.id)}>save</button>
                      <button data-testid="cancel" @click=${cancel(todo.id)}>cancel</button>
                    </span>`,
                  )}
                </li>`,
                { key: 'id' },
              )}
            </ul>`,
          ),
        ),
      )}
    </div>
  `;
});
