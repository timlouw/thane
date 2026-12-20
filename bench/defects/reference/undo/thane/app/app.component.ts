// The reference tasks in Thane. The list is an async computed, and one action saves every change: it puts the
// change over the list as an optimistic value, with a key for what the change sets (a task's mark, its title, or
// whether it is there), and sends it. What a task shows while saves of it are in the air, in whatever order they
// answer, is the framework's: a key's latest value shows, a value is taken away when its save is declined, and it
// stays until the list read after its save is in. The app keeps the undo history and the message.
import { action, computed, defineComponent, html, repeat, signal, when } from 'thane';
import { type Task, deleteTask, fetchTasks, renameTask, restoreTask, setDone } from '../api.js';

type Kind = 'rename' | 'toggle' | 'delete';

/** A change Undo can take back: the task as it showed before it */
type Entry = { seq: number; kind: Kind; before: Task };

/** A change as it is saved: what it shows, how it is sent, and what the message says when it is declined */
type Change = {
  key: string;
  show: (rows: Task[]) => Task[];
  send: () => Promise<unknown>;
  failure: string;
  /** the entry the change puts in the history, or the one an undo took out of it */
  entry: Entry | null;
  undid: Entry | null;
};

const KEEP = 5;
const marked = (done: boolean): string => (done ? 'done' : 'not done');
const byAge = (a: Entry, b: Entry): number => a.seq - b.seq;
const set = (id: number, values: Partial<Task>) => (rows: Task[]) =>
  rows.map((row) => (row.id === id ? { ...row, ...values } : row));
const without = (id: number) => (rows: Task[]) => rows.filter((row) => row.id !== id);
const withTask = (task: Task) => (rows: Task[]) =>
  rows.some((row) => row.id === task.id) ? rows : [...rows, task].sort((a, b) => a.id - b.id);

export const App = defineComponent(() => {
  const tasks = computed(async () => fetchTasks());
  const history = signal<Entry[]>([]);
  // The failed read a change was made after: the message of that one is over
  const seen = signal<Error | undefined>(undefined);
  let seq = 0;
  // The editors that are open, by task, with what each holds
  const drafts = signal<Record<number, string>>({});
  const type = (id: number, text: string) => drafts({ ...drafts(), [id]: text });
  const close = (id: number) => {
    const open = { ...drafts() };
    delete open[id];
    drafts(open);
  };

  const shown = computed(() => tasks() ?? []);
  const done = computed(() => shown().filter((task) => task.done).length);

  const save = action(async (change: Change) => {
    tasks.optimistic(change.show, { key: change.key });
    seen(tasks.error());
    const { entry, undid } = change;
    if (undid) history(history().filter((e) => e !== undid));
    else if (entry) history([...history(), entry].slice(-KEEP));
    try {
      await change.send();
    } catch (thrown) {
      history(undid ? [...history(), undid].sort(byAge).slice(-KEEP) : history().filter((e) => e !== entry));
      throw new Error(`${change.failure}: ${(thrown as Error).message}`);
    }
  });

  const message = computed(() => {
    const failed = tasks.error();
    return (
      save.error()?.message ?? (failed && failed !== seen() && tasks() ? `could not reload: ${failed.message}` : '')
    );
  });

  const entry = (kind: Kind, before: Task): Entry => ({ seq: ++seq, kind, before });

  const toggle = (task: Task) =>
    save({
      key: `done ${task.id}`,
      show: set(task.id, { done: !task.done }),
      send: () => setDone(task.id, !task.done),
      failure: `could not mark "${task.title}" ${marked(!task.done)}`,
      entry: entry('toggle', task),
      undid: null,
    });
  const remove = (task: Task) =>
    save({
      key: `gone ${task.id}`,
      show: without(task.id),
      send: () => deleteTask(task.id),
      failure: `could not delete "${task.title}"`,
      entry: entry('delete', task),
      undid: null,
    });
  const rename = (task: Task, title: string) =>
    save({
      key: `title ${task.id}`,
      show: set(task.id, { title }),
      send: () => renameTask(task.id, title),
      failure: `could not rename "${task.title}"`,
      entry: entry('rename', task),
      undid: null,
    });

  const saveTitle = (task: Task) => {
    const title = (drafts()[task.id] ?? '').trim();
    close(task.id);
    if (title !== '' && title !== task.title) rename(task, title);
  };

  const undo = () => {
    const undid = history().at(-1);
    if (!undid) return;
    const { before } = undid;
    const now = shown().find((task) => task.id === before.id) ?? before;
    if (undid.kind === 'rename') {
      save({
        key: `title ${before.id}`,
        show: set(before.id, { title: before.title }),
        send: () => renameTask(before.id, before.title),
        failure: `could not rename "${now.title}"`,
        entry: null,
        undid,
      });
    } else if (undid.kind === 'toggle') {
      save({
        key: `done ${before.id}`,
        show: set(before.id, { done: before.done }),
        send: () => setDone(before.id, before.done),
        failure: `could not mark "${now.title}" ${marked(before.done)}`,
        entry: null,
        undid,
      });
    } else {
      save({
        key: `gone ${before.id}`,
        show: withTask(before),
        send: () => restoreTask(before.id),
        failure: `could not restore "${before.title}"`,
        entry: null,
        undid,
      });
    }
  };

  return html`
    <p data-testid="saving">${save.pending() ? 'saving' : ''}</p>
    <p data-testid="message">${message()}</p>
    <button data-testid="undo" disabled=${history().length === 0} @click=${undo}>Undo (${history().length})</button>
    <section data-testid="tasks">
      ${when(
        tasks,
        html`
          ${when(shown().length === 0, html`<p>no tasks</p>`)}
          <ul>
            ${repeat(
              shown(),
              (task) => html`
                <li>
                  <span data-testid="task">${task.done ? `${task.title} (done)` : task.title}</span>
                  <input type="checkbox" data-testid="done" checked=${task.done} @change=${toggle(task)} />
                  <button data-testid="edit" @click=${type(task.id, task.title)}>Edit</button>
                  <button data-testid="delete" @click=${remove(task)}>Delete</button>
                  ${when(
                    drafts()[task.id] !== undefined,
                    html`<form @submit.prevent=${saveTitle(task)}>
                      <input
                        data-testid="title-input"
                        value=${drafts()[task.id]}
                        @input=${(e: Event) => type(task.id, (e.target as HTMLInputElement).value)}
                        @keydown.esc=${close(task.id)}
                      />
                      <button data-testid="save">Save</button>
                      <button data-testid="cancel" type="button" @click=${close(task.id)}>Cancel</button>
                    </form>`,
                  )}
                </li>
              `,
              { key: 'id' },
            )}
          </ul>
        `,
        {
          loading: html`<p>loading tasks</p>`,
          failed: html`<p>
            tasks error: ${tasks.error()?.message}
            <button data-testid="retry" @click=${tasks.reload()}>retry</button>
          </p>`,
        },
      )}
    </section>
    <p data-testid="count">${done()} of ${shown().length} done</p>
  `;
});
