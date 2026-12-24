import { css, defineComponent, html, repeat, signal, when, type Signal } from 'thane';
import { message, remove, rename, rows, saving, tasks, toggle, undo, undoCount } from './tasks.store.js';

type Editor = { text: Signal<string> };

export const App = defineComponent(() => {
  // The open editors, by task id: kept here so that nothing that arrives touches what was typed
  const editors = signal<ReadonlyMap<number, Editor>>(new Map());

  const open = (id: number, title: string) => {
    if (!editors().has(id)) editors(new Map(editors()).set(id, { text: signal(title) }));
  };
  const close = (id: number) => {
    const next = new Map(editors());
    next.delete(id);
    editors(next);
  };
  const submit = (id: number) => {
    const editor = editors().get(id);
    if (!editor) return;
    const text = editor.text();
    close(id);
    rename(id, text);
  };

  return {
    template: html`
      <h1>Tasks</h1>
      <p data-testid="count">${rows().filter((task) => task.done).length} of ${rows().length} done</p>
      <button data-testid="undo" disabled=${undoCount() === 0} @click=${undo()}>Undo (${undoCount()})</button>
      <p data-testid="saving">${saving() ? 'saving' : ''}</p>
      <p data-testid="message">${message()}</p>
      ${when(tasks() && tasks.error(), (error) => html`<p>${error.message}</p>`)}
      <div data-testid="tasks">
        ${when(
          tasks,
          html`
            <ul>
              ${repeat(
                rows(),
                (task) => html`
                  <li>
                    <span data-testid="task">${task.title}${task.done ? ' (done)' : ''}</span>
                    <input type="checkbox" data-testid="done" checked=${task.done} @click=${toggle(task.id)} />
                    <button data-testid="edit" @click=${open(task.id, task.title)}>edit</button>
                    <button data-testid="delete" @click=${remove(task.id)}>delete</button>
                    ${when(
                      editors().get(task.id),
                      (editor) => html`
                        <span>
                          <input
                            data-testid="title-input"
                            bind:value=${editor.text}
                            @keydown.enter.prevent=${submit(task.id)}
                            @keydown.esc=${close(task.id)}
                          />
                          <button data-testid="save" @click=${submit(task.id)}>save</button>
                          <button data-testid="cancel" @click=${close(task.id)}>cancel</button>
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
              <p>tasks error: ${tasks.error()?.message}</p>
              <button data-testid="retry" @click=${tasks.reload()}>retry</button>
            `,
          },
        )}
      </div>
    `,
    styles: css`
      li span {
        margin-right: 0.5rem;
      }
    `,
  };
});
