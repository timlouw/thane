import { defineComponent, html, repeat, signal, when } from 'thane';
import {
  doneCount,
  firstError,
  message,
  phase,
  reload,
  remove,
  rename,
  retry,
  saving,
  shown,
  toggle,
  undo,
  undoCount,
} from './tasks.store.js';

export const App = defineComponent(() => {
  const editing = signal(0);
  const draft = signal('');
  const save = () => {
    const task = shown().find((t) => t.id === editing());
    editing(0);
    if (task) rename(task, draft().trim());
  };
  const cancel = () => editing(0);
  const empty = html`<li>no tasks</li>`;

  return {
    template: html`
      <p data-testid="count">${doneCount()} of ${shown().length} done</p>
      <p data-testid="saving">${saving() ? 'saving' : ''}</p>
      <p data-testid="message">${message()}</p>
      <button data-testid="undo" disabled=${undoCount() === 0} @click=${undo}>Undo (${undoCount()})</button>
      <div data-testid="tasks">
        ${when(
          phase() === 'loading',
          html`<p>loading tasks</p>`,
          when(
            phase() === 'error',
            html`<p>tasks error: ${firstError()}</p>
              <button data-testid="retry" @click=${retry}>retry</button>`,
            html`<ul>
              ${repeat(
                shown(),
                (task) => html`
                  <li>
                    <span data-testid="task">${task.done ? `${task.title} (done)` : task.title}</span>
                    <input type="checkbox" data-testid="done" checked=${task.done} @click=${() => toggle(task)} />
                    <button
                      data-testid="edit"
                      @click=${() => {
                        draft(task.title);
                        editing(task.id);
                      }}
                    >
                      edit
                    </button>
                    <button data-testid="delete" @click=${() => remove(task)}>delete</button>
                    ${when(
                      editing() === task.id,
                      html`<input data-testid="title-input" bind:value=${draft} @keydown.enter=${save} @keydown.esc=${cancel} />
                        <button data-testid="save" @click=${save}>save</button>
                        <button data-testid="cancel" @click=${cancel}>cancel</button>`,
                    )}
                  </li>
                `,
                { key: 'id', empty },
              )}
            </ul>`,
          ),
        )}
      </div>
    `,
    onMount: () => {
      reload();
    },
  };
});
