import { defineComponent, html, repeat, when } from 'thane';
import {
  cancelEdit, count, editing, isDone, label, load, loadError, loadState, message, openEditor, remove, rowIds,
  saveEdit, saving, setDraft, toggle, undo, undoCount,
} from './tasks.store.js';

load();

export const App = defineComponent(
  () => html`
    <p data-testid="count">${count()}</p>
    <p data-testid="saving">${saving()}</p>
    <p data-testid="message">${message()}</p>
    <button data-testid="undo" disabled=${undoCount() === 0} @click=${undo}>Undo (${undoCount()})</button>
    <div data-testid="tasks">
      ${when(
        loadState() === 'loading',
        html`<p>loading tasks</p>`,
        when(
          loadState() === 'error',
          html`<div>tasks error: ${loadError()} <button data-testid="retry" @click=${load}>retry</button></div>`,
          when(
            rowIds().length === 0,
            html`<p>no tasks</p>`,
            html`<ul>
              ${repeat(
                rowIds(),
                (id) => html`<li>
                  <span data-testid="task">${label(id)}</span>
                  <input type="checkbox" data-testid="done" checked=${isDone(id)} @click=${() => toggle(id)} />
                  <button data-testid="edit" @click=${() => openEditor(id)}>edit</button>
                  <button data-testid="delete" @click=${() => remove(id)}>delete</button>
                  ${when(
                    id in editing(),
                    html`<span>
                      <input
                        data-testid="title-input"
                        value=${editing()[id] ?? ''}
                        @input=${(e: Event) => setDraft(id, (e.target as HTMLInputElement).value)}
                        @keydown.enter=${() => saveEdit(id)}
                        @keydown.esc=${() => cancelEdit(id)}
                      />
                      <button data-testid="save" @click=${() => saveEdit(id)}>save</button>
                      <button data-testid="cancel" @click=${() => cancelEdit(id)}>cancel</button>
                    </span>`,
                  )}
                </li>`,
                { key: (id) => id },
              )}
            </ul>`,
          ),
        ),
      )}
    </div>
  `,
);
