import { defineComponent, html, repeat, when } from 'thane';
import {
  closeEditor,
  doneCount,
  drafts,
  init,
  message,
  openEditor,
  remove,
  retry,
  saveEditor,
  saving,
  setDraft,
  shown,
  stack,
  tasksRead,
  toggle,
  undo,
} from './tasks.store.js';

export const App = defineComponent(() => {
  init();
  const empty = html`<li>no tasks</li>`;
  return html`
    <div>
      <button data-testid="undo" disabled=${stack().length === 0} @click=${undo}>Undo (${stack().length})</button>
      <span data-testid="saving">${saving() ? 'saving' : ''}</span>
      <span data-testid="count">${doneCount()} of ${shown().length} done</span>
    </div>
    <p data-testid="message">${message()}</p>
    <div data-testid="tasks">
      ${when(
        tasksRead() === undefined && tasksRead.loading(),
        html`<p>loading tasks</p>`,
        when(
          tasksRead() === undefined && tasksRead.error() !== undefined,
          html`<div>
            <p>tasks error: ${tasksRead.error()?.message ?? ''}</p>
            <button data-testid="retry" @click=${retry}>retry</button>
          </div>`,
          html`<ul>
            ${repeat(
              shown(),
              (task) => html`
                <li>
                  <span data-testid="task">${task.title + (task.done ? ' (done)' : '')}</span>
                  <input type="checkbox" data-testid="done" checked=${task.done} @click=${() => toggle(task.id)} />
                  <button data-testid="edit" @click=${() => openEditor(task.id)}>edit</button>
                  <button data-testid="delete" @click=${() => remove(task.id)}>delete</button>
                  ${when(
                    drafts()[task.id] !== undefined,
                    html`<span>
                      <input
                        data-testid="title-input"
                        value=${drafts()[task.id] ?? ''}
                        @input=${(e: Event) => setDraft(task.id, (e.target as HTMLInputElement).value)}
                        @keydown.enter=${() => saveEditor(task.id)}
                        @keydown.esc=${() => closeEditor(task.id)}
                      />
                      <button data-testid="save" @click=${() => saveEditor(task.id)}>save</button>
                      <button data-testid="cancel" @click=${() => closeEditor(task.id)}>cancel</button>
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
  `;
});
