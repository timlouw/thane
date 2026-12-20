import { defineComponent, html, repeat, when } from 'thane';
import {
  cancelEdit,
  doneCount,
  draft,
  editingId,
  errorText,
  load,
  message,
  openEditor,
  remove,
  rows,
  saveEdit,
  saving,
  toggle,
  undo,
  undoCount,
  view,
} from './tasks.store.js';

load();

export const App = defineComponent(() => {
  const empty = html`<li>no tasks</li>`;
  return html`
    <div data-testid="tasks">
      ${when(
        view() === 'loading',
        html`<p>loading tasks</p>`,
        when(
          view() === 'error',
          html`<p>tasks error: ${errorText()}</p>
            <button data-testid="retry" @click=${load()}>retry</button>`,
          html`<ul>
            ${repeat(
              rows(),
              (task) => html`
                <li>
                  <span data-testid="task">${task.title}${task.done ? ' (done)' : ''}</span>
                  <input type="checkbox" data-testid="done" checked=${task.done} @click=${toggle(task)} />
                  <button data-testid="edit" @click=${openEditor(task)}>edit</button>
                  <button data-testid="delete" @click=${remove(task)}>delete</button>
                  ${when(
                    editingId() === task.id,
                    html`<input
                        data-testid="title-input"
                        bind:value=${draft}
                        @keydown.enter=${saveEdit(task)}
                        @keydown.esc=${cancelEdit()}
                      />
                      <button data-testid="save" @click=${saveEdit(task)}>save</button>
                      <button data-testid="cancel" @click=${cancelEdit()}>cancel</button>`,
                  )}
                </li>
              `,
              { key: 'id', empty },
            )}
          </ul>`,
        ),
      )}
    </div>
    <button data-testid="undo" disabled=${undoCount() === 0} @click=${undo()}>Undo (${undoCount()})</button>
    <p data-testid="saving">${saving()}</p>
    <p data-testid="message">${message()}</p>
    <p data-testid="count">${doneCount()} of ${rows().length} done</p>
  `;
});
