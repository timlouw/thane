import { defineComponent, html, repeat, when } from 'thane';
import {
  cancelEdit,
  doneCount,
  draftOf,
  editing,
  finishEdit,
  firstError,
  loaded,
  loadingFirst,
  message,
  removeTask,
  retry,
  rows,
  saving,
  startEdit,
  toggleTask,
  undo,
  undoCount,
} from './tasks.store.js';

export const App = defineComponent(() => ({
  template: html`
    <main>
      <h1>Tasks</h1>
      <p>
        <button data-testid="undo" disabled=${undoCount() === 0} @click=${undo}>Undo (${undoCount()})</button>
        <span data-testid="saving">${saving() ? 'saving' : ''}</span>
      </p>
      <p data-testid="count">${doneCount()} of ${rows().length} done</p>
      <p data-testid="message">${message()}</p>
      <div data-testid="tasks">
        ${when(loadingFirst(), html`<p>loading tasks</p>`)}
        ${when(firstError(), (error) => html`<p>tasks error: ${error.message}</p>`)}
        ${when(firstError(), html`<button data-testid="retry" @click=${retry}>retry</button>`)}
        ${when(loaded() && rows().length === 0, html`<p>no tasks</p>`)}
        <ul>
          ${repeat(
            rows(),
            (row) => html`
              <li>
                <span data-testid="task">${row.title}${row.done ? ' (done)' : ''}</span>
                <input type="checkbox" data-testid="done" checked=${row.done} @change=${() => toggleTask(row.id)} />
                <button data-testid="edit" @click=${() => startEdit(row.id)}>edit</button>
                <button data-testid="delete" @click=${() => removeTask(row.id)}>delete</button>
                ${when(
                  editing().includes(row.id),
                  html`
                    <span>
                      <input
                        data-testid="title-input"
                        bind:value=${draftOf(row.id)}
                        @keydown.enter=${() => finishEdit(row.id)}
                        @keydown.esc=${() => cancelEdit(row.id)}
                      />
                      <button data-testid="save" @click=${() => finishEdit(row.id)}>save</button>
                      <button data-testid="cancel" @click=${() => cancelEdit(row.id)}>cancel</button>
                    </span>
                  `,
                )}
              </li>
            `,
            { key: 'id' },
          )}
        </ul>
      </div>
    </main>
  `,
}));
