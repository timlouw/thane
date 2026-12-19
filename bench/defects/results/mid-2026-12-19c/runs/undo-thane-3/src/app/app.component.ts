import { defineComponent, html, repeat, when } from 'thane';
import {
  closeEditor, doneCount, drafts, load, message, openEditor, remove, rows, saveEditor,
  saving, setDraft, status, statusError, toggle, undo, undoCount,
} from './tasks.store.js';

export const App = defineComponent(() => ({
  template: html`
    <button data-testid="undo" disabled=${undoCount() === 0} @click=${undo}>Undo (${undoCount()})</button>
    <span data-testid="saving">${saving() ? 'saving' : ''}</span>
    <p data-testid="message">${message()}</p>
    <p data-testid="count">${doneCount()} of ${rows().length} done</p>
    <div data-testid="tasks">
      ${when(
        status() === 'loading',
        html`<p>loading tasks</p>`,
        when(
          status() === 'error',
          html`<p>tasks error: ${statusError()}</p><button data-testid="retry" @click=${load}>retry</button>`,
          when(
            rows().length === 0,
            html`<p>no tasks</p>`,
            html`<ul>
              ${repeat(
                rows(),
                (task) => html`<li>
                  <span data-testid="task">${task.title}${task.done ? ' (done)' : ''}</span>
                  <input type="checkbox" data-testid="done" checked=${task.done} @click=${(e: Event) => toggle(task.id, (e.target as HTMLInputElement).checked)} />
                  <button data-testid="edit" @click=${() => openEditor(task.id)}>edit</button>
                  <button data-testid="delete" @click=${() => remove(task.id)}>delete</button>
                  ${when(
                    drafts()[task.id] !== undefined,
                    html`<input data-testid="title-input" value=${drafts()[task.id] ?? ''}
                        @input=${(e: Event) => setDraft(task.id, (e.target as HTMLInputElement).value)}
                        @keydown.enter=${() => saveEditor(task.id)}
                        @keydown.esc=${() => closeEditor(task.id)} />
                      <button data-testid="save" @click=${() => saveEditor(task.id)}>save</button>
                      <button data-testid="cancel" @click=${() => closeEditor(task.id)}>cancel</button>`,
                  )}
                </li>`,
                { key: 'id' },
              )}
            </ul>`,
          ),
        ),
      )}
    </div>
  `,
  onMount: () => {
    void load();
  },
}));
