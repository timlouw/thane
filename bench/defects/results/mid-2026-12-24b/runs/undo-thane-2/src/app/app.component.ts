import { defineComponent, html, repeat, when } from 'thane';
import {
  cancel,
  doneCount,
  edit,
  editors,
  loaded,
  message,
  remove,
  rename,
  saving,
  shown,
  toggle,
  undo,
  undoCount,
} from './tasks.store.js';

export const App = defineComponent(
  () => html`
    <button data-testid="undo" disabled=${undoCount() === 0} @click=${undo()}>Undo (${undoCount()})</button>
    <div data-testid="saving">${saving() ? 'saving' : ''}</div>
    <div data-testid="message">${message()}</div>
    <div data-testid="count">${doneCount()} of ${shown().length} done</div>
    <div data-testid="tasks">
      ${when(
        loaded,
        html`
          <ul>
            ${repeat(
              shown(),
              (task) => html`
                <li>
                  <span data-testid="task">${task.title}${task.done ? ' (done)' : ''}</span>
                  <input type="checkbox" data-testid="done" checked=${task.done} @click=${toggle(task.id)} />
                  <button data-testid="edit" @click=${edit(task.id)}>edit</button>
                  <button data-testid="delete" @click=${remove(task.id)}>delete</button>
                  ${when(
                    editors().get(task.id),
                    (draft) => html`
                      <span>
                        <input
                          data-testid="title-input"
                          bind:value=${draft}
                          @keydown.enter.prevent=${rename(task.id)}
                          @keydown.esc.prevent=${cancel(task.id)}
                        />
                        <button data-testid="save" @click=${rename(task.id)}>save</button>
                        <button data-testid="cancel" @click=${cancel(task.id)}>cancel</button>
                      </span>
                    `,
                  )}
                </li>
              `,
              { key: 'id', empty: html`<li>no tasks</li>` },
            )}
          </ul>
        `,
        {
          loading: html`<p>loading tasks</p>`,
          failed: html`
            <p>tasks error: ${loaded.error()?.message}</p>
            <button data-testid="retry" @click=${loaded.reload()}>retry</button>
          `,
        },
      )}
    </div>
  `,
);
