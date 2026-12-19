// The task list as a service. What the server last said (`server`) is kept apart from the changes laid over it
// (`changes`, oldest first). A change stands while any change of the same task and field is saving, or its list read
// has not arrived; a declined one leaves on its own. The undo history keeps the five latest changes, and an undo is
// a change of its own that remembers the entry it took, to put it back.
import { Service, computed, signal } from '@angular/core';
import { type Task, deleteTask, fetchTasks, renameTask, restoreTask, setDone } from '../api.js';

type Field = 'title' | 'done' | 'gone';
type Kind = 'rename' | 'toggle' | 'delete';

/** A change the history can take back: the task as it showed before it */
interface Entry {
  seq: number;
  kind: Kind;
  before: Task;
}

interface Change {
  seq: number;
  id: number;
  field: Field;
  value: string | boolean;
  /** the task to show again when a delete is taken back and the server no longer lists it */
  restores: Task | null;
  saving: boolean;
  /** the read asked after the save was accepted */
  read: number | null;
  /** what the message says when the save is declined */
  failure: string;
  /** an undo's entry, which goes back in the history when the undo is declined */
  undid: Entry | null;
}

const KEEP = 5;
const marked = (done: boolean): string => (done ? 'done' : 'not done');

/** The changes of every task field whose saves have all answered and whose last read has arrived are dropped */
function settle(changes: Change[], shownRead: number): Change[] {
  const open = new Set<string>();
  for (const c of changes) if (c.saving || c.read === null || c.read > shownRead) open.add(`${c.id} ${c.field}`);
  return changes.filter((c) => open.has(`${c.id} ${c.field}`));
}

@Service()
export class TaskList {
  readonly first = signal<'loading' | 'failed' | 'done'>('loading');
  readonly firstMessage = signal('');
  readonly message = signal('');
  private readonly server = signal<Task[]>([]);
  private readonly changes = signal<Change[]>([]);
  readonly history = signal<Entry[]>([]);
  private reads = 0;
  private seqs = 0;
  /** the newest read that has been shown */
  private shownRead = 0;

  /** The tasks as they show: the server's, with every standing change laid over them in order */
  readonly tasks = computed(() => {
    const tasks = new Map(this.server().map((task) => [task.id, { ...task }]));
    const gone = new Set<number>();
    for (const c of this.changes()) {
      if (c.field === 'gone') {
        if (c.value) gone.add(c.id);
        else {
          gone.delete(c.id);
          if (!tasks.has(c.id) && c.restores !== null) tasks.set(c.id, { ...c.restores });
        }
        continue;
      }
      const task = tasks.get(c.id);
      if (task === undefined) continue;
      if (c.field === 'title') task.title = c.value as string;
      else task.done = c.value as boolean;
    }
    return [...tasks.values()].filter((task) => !gone.has(task.id)).sort((a, b) => a.id - b.id);
  });
  readonly saving = computed(() => this.changes().some((c) => c.saving));

  constructor() {
    this.read(true);
  }

  retry(): void {
    this.first.set('loading');
    this.read(true);
  }

  toggle(task: Task): void {
    const done = !task.done;
    const failure = `could not mark "${task.title}" ${marked(done)}`;
    this.make(task, 'done', done, failure, () => setDone(task.id, done), 'toggle');
  }

  remove(task: Task): void {
    this.make(task, 'gone', true, `could not delete "${task.title}"`, () => deleteTask(task.id), 'delete');
  }

  rename(task: Task, title: string): void {
    this.make(task, 'title', title, `could not rename "${task.title}"`, () => renameTask(task.id, title), 'rename');
  }

  undo(): void {
    const entry = this.history().at(-1);
    if (entry === undefined) return;
    const { before } = entry;
    const now = this.tasks().find((task) => task.id === before.id) ?? before;
    if (entry.kind === 'rename') {
      const failure = `could not rename "${now.title}"`;
      this.make(now, 'title', before.title, failure, () => renameTask(before.id, before.title), null, entry);
    } else if (entry.kind === 'toggle') {
      const failure = `could not mark "${now.title}" ${marked(before.done)}`;
      this.make(now, 'done', before.done, failure, () => setDone(before.id, before.done), null, entry);
    } else {
      const failure = `could not restore "${before.title}"`;
      this.make(before, 'gone', false, failure, () => restoreTask(before.id), null, entry);
    }
  }

  private make(
    task: Task,
    field: Field,
    value: string | boolean,
    failure: string,
    save: () => Promise<unknown>,
    kind: Kind | null,
    undid: Entry | null = null,
  ): void {
    const seq = ++this.seqs;
    const change: Change = {
      seq,
      id: task.id,
      field,
      value,
      restores: field === 'gone' && value === false ? task : null,
      saving: true,
      read: null,
      failure,
      undid,
    };
    this.changes.update((changes) => [...changes, change]);
    this.history.update((history) =>
      undid !== null
        ? history.filter((e) => e !== undid)
        : kind !== null
          ? [...history, { seq, kind, before: task }].slice(-KEEP)
          : history,
    );
    this.message.set('');
    save().then(
      () => {
        const read = this.read(false);
        this.changes.update((changes) => changes.map((c) => (c.seq === seq ? { ...c, saving: false, read } : c)));
      },
      (thrown: Error) => {
        const declined = this.changes().find((c) => c.seq === seq);
        if (declined === undefined) return;
        this.changes.update((changes) =>
          settle(
            changes.filter((c) => c !== declined),
            this.shownRead,
          ),
        );
        this.history.update((history) =>
          declined.undid !== null
            ? [...history, declined.undid].sort((a, b) => a.seq - b.seq).slice(-KEEP)
            : history.filter((e) => e.seq !== declined.seq),
        );
        this.message.set(`${declined.failure}: ${thrown.message}`);
      },
    );
  }

  /** Asks for the tasks, and returns the number of the read */
  private read(first: boolean): number {
    const mine = ++this.reads;
    fetchTasks().then(
      (tasks) => {
        if (mine <= this.shownRead) return;
        this.shownRead = mine;
        this.first.set('done');
        this.server.set(tasks);
        this.changes.update((changes) => settle(changes, mine));
      },
      (thrown: Error) => {
        if (first) {
          this.first.set('failed');
          this.firstMessage.set(thrown.message);
        } else this.message.set(`could not reload: ${thrown.message}`);
      },
    );
    return mine;
  }
}
