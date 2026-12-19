import { defineComponent, html, repeat, when } from 'thane';
import {
  closeEdit,
  doneCount,
  drafts,
  errorText,
  load,
  message,
  openEdit,
  remove,
  rows,
  saveEdit,
  saving,
  setDraft,
  status,
  toggle,
  undo,
  undoCount,
} from './tasks.store.js';

export const App = defineComponent(() => {
  const empty = html`<li>no tasks</li>`;
  return {
    onMount: () => load(),
    template: html`
      <div data-testid="tasks">
        ${when(
          status() === 'loading',
          html`<p>loading tasks</p>`,
          when(
            status() === 'error',
            html`<p>tasks error: ${errorText()} <button data-testid="retry" @click=${load()}>retry</button></p>`,
            html`<ul>
              ${repeat(
                rows(),
                (task) => html`
                  <li>
                    <span data-testid="task">${task.done ? `${task.title} (done)` : task.title}</span>
                    <input type="checkbox" data-testid="done" checked=${task.done} @click=${toggle(task.id)} />
                    <button data-testid="edit" @click=${openEdit(task.id)}>edit</button>
                    <button data-testid="delete" @click=${remove(task.id)}>delete</button>
                    ${when(
                      drafts()[task.id] !== undefined,
                      html`<input
                          data-testid="title-input"
                          value=${drafts()[task.id]}
                          @input=${(e: Event) => setDraft(task.id, (e.target as HTMLInputElement).value)}
                          @keydown.enter=${saveEdit(task.id)}
                          @keydown.esc=${closeEdit(task.id)}
                        /><button data-testid="save" @click=${saveEdit(task.id)}>save</button
                        ><button data-testid="cancel" @click=${closeEdit(task.id)}>cancel</button>`,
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
    `,
  };
});
