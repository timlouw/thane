import { defineComponent, html, repeat, when } from 'thane';
import {
  closeEditor,
  doneCount,
  draftFor,
  editing,
  errorText,
  load,
  message,
  openEditor,
  remove,
  rows,
  saveEditor,
  saving,
  status,
  toggle,
  undo,
  undoCount,
} from './tasks.store.js';

export const App = defineComponent(() => {
  load();
  return html`
    <h1>Tasks</h1>
    <div data-testid="tasks">
      ${when(
        status() === 'loading',
        html`<p>loading tasks</p>`,
        when(
          status() === 'error',
          html`<p>tasks error: ${errorText()} <button data-testid="retry" @click=${load}>retry</button></p>`,
          when(
            rows().length === 0,
            html`<p>no tasks</p>`,
            html`<ul>
              ${repeat(
                rows(),
                (t) => html`<li>
                  <span data-testid="task">${t.title + (t.done ? ' (done)' : '')}</span>
                  ${when(
                    editing().includes(t.id),
                    html`<span>
                      <input
                        data-testid="title-input"
                        bind:value=${draftFor(t.id)}
                        @keydown.enter=${() => saveEditor(t.id)}
                        @keydown.esc=${() => closeEditor(t.id)}
                      />
                      <button data-testid="save" @click=${() => saveEditor(t.id)}>Save</button>
                      <button data-testid="cancel" @click=${() => closeEditor(t.id)}>Cancel</button>
                    </span>`,
                  )}
                  <input type="checkbox" data-testid="done" checked=${t.done} @change=${() => toggle(t.id)} />
                  <button data-testid="edit" @click=${() => openEditor(t.id)}>Edit</button>
                  <button data-testid="delete" @click=${() => remove(t.id)}>Delete</button>
                </li>`,
                { key: 'id' },
              )}
            </ul>`,
          ),
        ),
      )}
    </div>
    <p data-testid="count">${doneCount()} of ${rows().length} done</p>
    <button data-testid="undo" disabled=${undoCount() === 0} @click=${undo}>Undo (${undoCount()})</button>
    <p data-testid="saving">${saving()}</p>
    <p data-testid="message">${message()}</p>
  `;
});
