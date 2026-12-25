import { defineComponent, html, repeat, signal, when } from 'thane';
import {
  deleteRow,
  doneCount,
  message,
  renameRow,
  rows,
  saving,
  shownRow,
  todos,
  toggleDone,
  undoable,
  undoLast,
} from './tasks.store.js';

export const App = defineComponent(() => {
  const draft = signal('');
  const editing = signal<number | undefined>(undefined);

  const startEdit = (id: number) => {
    const row = shownRow(id);
    if (row === undefined) return;
    draft(row.title);
    editing(id);
  };
  const finishEdit = () => {
    const id = editing();
    editing(undefined);
    if (id !== undefined) renameRow(id, draft());
  };
  const cancelEdit = () => editing(undefined);
  const removeRow = (id: number) => {
    if (editing() === id) editing(undefined);
    deleteRow(id);
  };

  return {
    template: html`
      <h1>Tasks</h1>
      <button data-testid="undo" disabled=${undoable() === 0} @click=${undoLast}>Undo (${undoable()})</button>
      <p data-testid="count">${doneCount()} of ${rows().length} done</p>
      <p data-testid="saving">${saving()}</p>
      <p data-testid="message">${message()}</p>
      ${when(
        todos,
        html`
          <ul>
            ${repeat(
              rows(),
              (row) => html`
                <li>
                  <span data-testid="task">${row.title}${row.done ? ' (done)' : ''}</span>
                  <input type="checkbox" data-testid="done" checked=${row.done} @change=${() => toggleDone(row.id)} />
                  <button data-testid="edit" @click=${() => startEdit(row.id)}>edit</button>
                  <button data-testid="delete" @click=${() => removeRow(row.id)}>delete</button>
                  ${when(
                    editing() === row.id,
                    html`
                      <input data-testid="title-input" bind:value=${draft} @keydown.enter=${finishEdit} @keydown.esc=${cancelEdit} />
                      <button data-testid="save" @click=${finishEdit}>save</button>
                      <button data-testid="cancel" @click=${cancelEdit}>cancel</button>
                    `,
                  )}
                </li>
              `,
              { key: 'id' },
            )}
          </ul>
        `,
        {
          loading: html`<p data-testid="tasks">loading tasks</p>`,
          failed: html`
            <p data-testid="tasks">tasks error: ${todos.error()?.message ?? ''}</p>
            <button data-testid="retry" @click=${todos.reload()}>retry</button>
          `,
        },
      )}
      ${when(todos() !== undefined && rows().length === 0, html`<p data-testid="tasks">no tasks</p>`)}
    `,
  };
});
