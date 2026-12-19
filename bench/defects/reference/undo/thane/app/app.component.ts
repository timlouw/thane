// The reference task list in Thane. The list is an async computed, and the changes laid over it are a signal of
// their own (`changes`, oldest first), not optimistic values: a declined change must leave on its own, and an
// undo that is declined must show again the change it took back, which a value given with a key no longer has.
// A change stands while any change of the same task and field is saving, or until the list read after its save
// is in. One action saves every change; the undo history keeps the five latest, and an undo is a change that
// remembers the entry it took, to put it back if it is declined.
import { action, computed, defineComponent, html, repeat, signal, when } from 'thane';
import { type Task, deleteTask, fetchTasks, renameTask, restoreTask, setDone } from '../api.js';

type Field = 'title' | 'done' | 'gone';
type Kind = 'rename' | 'toggle' | 'delete';

/** A change Undo can take back: the task as it showed before it */
type Entry = { seq: number; kind: Kind; before: Task };

type Change = {
  id: number;
  field: Field;
  value: string | boolean;
  /** the task to show again when a delete is taken back and the server no longer lists it */
  restores: Task | null;
  saving: boolean;
  /** the read asked after the save was accepted: the change stands until a read as late as it is in */
  read: number;
  /** what the message says when the save is declined */
  failure: string;
  /** the entry the change puts in the history, or the one an undo took out of it */
  entry: Entry | null;
  undid: Entry | null;
};

const KEEP = 5;
const marked = (done: boolean): string => (done ? 'done' : 'not done');
const byAge = (a: Entry, b: Entry): number => a.seq - b.seq;

/** The changes that still stand: those of a task field that has a save in the air or a read still to come */
const standing = (changes: Change[], landed: number): Change[] => {
  const open = new Set<string>();
  for (const c of changes) if (c.saving || c.read > landed) open.add(`${c.id} ${c.field}`);
  return changes.filter((c) => open.has(`${c.id} ${c.field}`));
};

/** The tasks as they show: the server's, with every standing change laid over them in order */
const overlay = (server: Task[], changes: Change[]): Task[] => {
  const tasks = new Map(server.map((task) => [task.id, { ...task }]));
  const gone = new Set<number>();
  for (const c of changes) {
    if (c.field === 'gone') {
      if (c.value) gone.add(c.id);
      else {
        gone.delete(c.id);
        if (!tasks.has(c.id) && c.restores) tasks.set(c.id, { ...c.restores });
      }
      continue;
    }
    const task = tasks.get(c.id);
    if (!task) continue;
    if (c.field === 'title') task.title = c.value as string;
    else task.done = c.value as boolean;
  }
  return [...tasks.values()].filter((task) => !gone.has(task.id)).sort((a, b) => a.id - b.id);
};

export const App = defineComponent(() => {
  const tasks = computed(async () => fetchTasks());
  const changes = signal<Change[]>([]);
  const history = signal<Entry[]>([]);
  // The newest read that is in, and how many have been asked
  const landed = signal(0);
  let asked = 0;
  let seq = 0;
  // The editors that are open, by task, with what each holds. Here and not in the row: a row is made again when
  // its task changes, and what was typed must stay
  const drafts = signal<Record<number, string>>({});
  const type = (id: number, text: string) => drafts({ ...drafts(), [id]: text });
  const close = (id: number) => {
    const open = { ...drafts() };
    delete open[id];
    drafts(open);
  };

  const shown = computed(() => overlay(tasks() ?? [], standing(changes(), landed())));
  const done = computed(() => shown().filter((task) => task.done).length);
  const saving = computed(() => changes().some((c) => c.saving));

  const save = action(async (change: Change, send: () => Promise<unknown>) => {
    changes([...changes(), change]);
    if (change.undid) history(history().filter((e) => e !== change.undid));
    else if (change.entry) history([...history(), change.entry].slice(-KEEP));
    try {
      await send();
    } catch (thrown) {
      changes(changes().filter((c) => c !== change));
      const undid = change.undid;
      history(undid ? [...history(), undid].sort(byAge).slice(-KEEP) : history().filter((e) => e !== change.entry));
      // What the call throws is the message: `error()` is the latest call's, and the next call clears it
      throw new Error(`${change.failure}: ${(thrown as Error).message}`);
    }
    change.saving = false;
    change.read = ++asked;
    changes([...changes()]);
    tasks.reload();
    try {
      await tasks.load();
      // What loaded is the newest read: every read asked so far is in
      landed(asked);
      changes(standing(changes(), landed()));
    } catch (thrown) {
      throw new Error(`could not reload: ${(thrown as Error).message}`);
    }
  });

  const make = (
    task: Task,
    field: Field,
    value: string | boolean,
    failure: string,
    send: () => Promise<unknown>,
    kind: Kind | null,
    undid: Entry | null = null,
  ) => {
    const change: Change = {
      id: task.id,
      field,
      value,
      restores: field === 'gone' && value === false ? task : null,
      saving: true,
      read: Infinity,
      failure,
      entry: kind ? { seq: ++seq, kind, before: task } : null,
      undid,
    };
    void save(change, send);
  };

  const toggle = (task: Task) =>
    make(
      task,
      'done',
      !task.done,
      `could not mark "${task.title}" ${marked(!task.done)}`,
      () => setDone(task.id, !task.done),
      'toggle',
    );
  const remove = (task: Task) =>
    make(task, 'gone', true, `could not delete "${task.title}"`, () => deleteTask(task.id), 'delete');
  const rename = (task: Task, title: string) =>
    make(task, 'title', title, `could not rename "${task.title}"`, () => renameTask(task.id, title), 'rename');

  const saveTitle = (task: Task) => {
    const title = (drafts()[task.id] ?? '').trim();
    close(task.id);
    if (title !== '' && title !== task.title) rename(task, title);
  };

  const undo = () => {
    const entry = history().at(-1);
    if (!entry) return;
    const { before } = entry;
    const now = shown().find((task) => task.id === before.id) ?? before;
    if (entry.kind === 'rename') {
      const failure = `could not rename "${now.title}"`;
      make(now, 'title', before.title, failure, () => renameTask(before.id, before.title), null, entry);
    } else if (entry.kind === 'toggle') {
      const failure = `could not mark "${now.title}" ${marked(before.done)}`;
      make(now, 'done', before.done, failure, () => setDone(before.id, before.done), null, entry);
    } else {
      make(before, 'gone', false, `could not restore "${before.title}"`, () => restoreTask(before.id), null, entry);
    }
  };

  return html`
    <p data-testid="saving">${saving() ? 'saving' : ''}</p>
    <p data-testid="message">${save.error()?.message ?? ''}</p>
    <button data-testid="undo" disabled=${history().length === 0} @click=${undo}>Undo (${history().length})</button>
    <section data-testid="tasks">
      ${when(
        tasks(),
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
        when(
          tasks.error(),
          (error) =>
            html`<p>
              tasks error: ${error.message}
              <button data-testid="retry" @click=${tasks.reload()}>retry</button>
            </p>`,
          html`<p>loading tasks</p>`,
        ),
      )}
    </section>
    <p data-testid="count">${done()} of ${shown().length} done</p>
  `;
});
