import { defineComponent, html, repeat, when } from 'thane';
import {
  closeEditor,
  doneCount,
  drafts,
  load,
  loadError,
  message,
  openEditor,
  remove,
  saveEditor,
  saving,
  setDraft,
  shown,
  status,
  toggle,
  total,
  undo,
  undoCount,
} from './tasks.store.js';

export const App = defineComponent(() => {
  const empty = html`<li>no tasks</li>`;
  return html`
    <div data-testid="tasks">
      ${when(
        status() === 'loading',
        html`<p>loading tasks</p>`,
        when(
          status() === 'error',
          html`<p>tasks error: ${loadError()} <button data-testid="retry" @click=${load()}>retry</button></p>`,
          html`<ul>
            ${repeat(
              shown(),
              (task) => html`
                <li>
                  <span data-testid="task">${task.title}${task.done ? ' (done)' : ''}</span>
                  <input type="checkbox" data-testid="done" checked=${task.done} @click=${toggle(task.id, !task.done)} />
                  <button data-testid="edit" @click=${openEditor(task.id)}>edit</button>
                  <button data-testid="delete" @click=${remove(task.id)}>delete</button>
                  ${when(
                    drafts()[task.id] !== undefined,
                    html`<span>
                      <input
                        data-testid="title-input"
                        value=${drafts()[task.id]}
                        @input=${(e: Event) => setDraft(task.id, (e.target as HTMLInputElement).value)}
                        @keydown.enter=${saveEditor(task.id)}
                        @keydown.esc=${closeEditor(task.id)}
                      />
                      <button data-testid="save" @click=${saveEditor(task.id)}>save</button>
                      <button data-testid="cancel" @click=${closeEditor(task.id)}>cancel</button>
                    </span>`,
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
    <p data-testid="count">${doneCount()} of ${total()} done</p>
  `;
});
