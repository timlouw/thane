import { defineComponent, html, repeat, when } from 'thane';
import {
  airCount, cancel, doneCount, draft, edit, editing, load, loadError, message, remove, save, shown, state,
  toggle, undo, undoCount,
} from './tasks.store.js';

const empty = html`<li>no tasks</li>`;

function label(title: string, done: boolean): string {
  return done ? `${title} (done)` : title;
}

export const App = defineComponent(() => {
  load();
  return html`
    <div data-testid="tasks">
      ${when(
        state() === 'loading',
        html`loading tasks`,
        when(
          state() === 'error',
          html`tasks error: ${loadError()}`,
          html`<ul>
            ${repeat(
              shown(),
              (task) => html`<li>
                <span data-testid="task">${label(task.title, task.done)}</span>
                <input type="checkbox" data-testid="done" checked=${task.done} @click=${toggle(task.id)} />
                <button data-testid="edit" @click=${edit(task.id)}>edit</button>
                <button data-testid="delete" @click=${remove(task.id)}>delete</button>
                ${when(
                  editing()[task.id] !== undefined,
                  html`<input
                      data-testid="title-input"
                      value=${editing()[task.id]}
                      @input=${(e: Event) => draft(task.id, (e.target as HTMLInputElement).value)}
                      @keydown.enter=${save(task.id)}
                      @keydown.esc=${cancel(task.id)}
                    />
                    <button data-testid="save" @click=${save(task.id)}>save</button>
                    <button data-testid="cancel" @click=${cancel(task.id)}>cancel</button>`,
                )}
              </li>`,
              { key: 'id', empty },
            )}
          </ul>`,
        ),
      )}
    </div>
    ${when(state() === 'error', html`<button data-testid="retry" @click=${load()}>retry</button>`)}
    <p data-testid="count">${doneCount()} of ${shown().length} done</p>
    <button data-testid="undo" disabled=${undoCount() === 0} @click=${undo()}>Undo (${undoCount()})</button>
    <p data-testid="saving">${airCount() > 0 ? 'saving' : ''}</p>
    <p data-testid="message">${message()}</p>
  `;
});
