import { computed, Service, signal } from '@angular/core';
import { deleteTask, fetchTasks, renameTask, restoreTask, setDone, type Task } from '../api.js';

interface Values {
  title: string;
  done: boolean;
  deleted: boolean;
}

type Edit = { [F in keyof Values]: { field: F; value: Values[F] } }[keyof Values];

/** One click that is saved: a change, or an undo of one. Declined ones are removed. */
type Change = Edit & {
  key: number;
  taskId: number;
  /** what the field showed before this change, as if declined changes had never been made */
  before: Values[keyof Values];
  /** the title the task showed when the change was made */
  title: string;
  /** the key of the change this one takes back */
  undoes?: number;
  /** the number of the list read asked after the save was accepted */
  readNo?: number;
};

interface Server {
  /** the number of the read shown; 0 until the first one */
  readNo: number;
  /** every task ever read, as last read */
  known: ReadonlyMap<number, Task>;
  /** the ids in the read shown */
  present: ReadonlySet<number>;
}

const UNDO_DEPTH = 5;

@Service()
export class TaskStore {
  private readonly server = signal<Server>({ readNo: 0, known: new Map(), present: new Set() });
  private readonly changes = signal<readonly Change[]>([]);
  private readonly savesInAir = signal(0);
  private reads = 0;
  private keys = 0;

  readonly loadError = signal<string | null>(null);
  readonly message = signal('');
  readonly loaded = computed(() => this.server().readNo > 0);
  readonly saving = computed(() => this.savesInAir() > 0);

  /** The rows as the page shows them: the last read, under the changes it does not cover yet. */
  readonly rows = computed<Task[]>(() => {
    const { readNo, known, present } = this.server();
    const groups = new Map<string, Change[]>();
    for (const change of this.changes()) {
      const name = `${change.taskId} ${change.field}`;
      const group = groups.get(name);
      if (group) group.push(change);
      else groups.set(name, [change]);
    }
    const shown = <F extends keyof Values>(id: number, field: F, read: Values[F]): Values[F] => {
      const group = groups.get(`${id} ${field}`);
      const covered =
        present.has(id) && group?.every((c) => c.readNo !== undefined && c.readNo <= readNo);
      return !group || covered ? read : (group[group.length - 1].value as Values[F]);
    };
    return [...known.values()]
      .filter((task) => !shown(task.id, 'deleted', !present.has(task.id)))
      .map((task) => ({
        id: task.id,
        title: shown(task.id, 'title', task.title),
        done: shown(task.id, 'done', task.done),
      }))
      .sort((a, b) => a.id - b.id);
  });

  /** The changes Undo can take back, oldest first. */
  private readonly undoable = computed(() => {
    let stack: Change[] = [];
    for (const change of this.changes()) {
      if (change.undoes === undefined) stack = [...stack, change].slice(-UNDO_DEPTH);
      else stack = stack.filter((c) => c.key !== change.undoes);
    }
    return stack;
  });

  readonly undoCount = computed(() => this.undoable().length);

  constructor() {
    this.load();
  }

  load(): void {
    this.loadError.set(null);
    void this.read((error) => this.loadError.set(error));
  }

  toggle(task: Task): void {
    this.make(task, { field: 'done', value: !task.done }, task.done);
  }

  remove(task: Task): void {
    this.make(task, { field: 'deleted', value: true }, false);
  }

  rename(task: Task, title: string): void {
    if (title && title !== task.title) {
      this.make(task, { field: 'title', value: title }, task.title);
    }
  }

  undo(): void {
    const target = this.undoable().at(-1);
    if (!target) return;
    const { taskId, field, before, key } = target;
    const row = this.rows().find((task) => task.id === taskId);
    const title = row?.title ?? this.server().known.get(taskId)?.title ?? target.title;
    const current = field === 'deleted' ? !row : (row?.[field] ?? target.value);
    this.save({
      ...({ field, value: before } as Edit),
      key: ++this.keys,
      taskId,
      before: current,
      title,
      undoes: key,
    });
  }

  private make(task: Task, edit: Edit, before: Change['before']): void {
    this.save({ ...edit, key: ++this.keys, taskId: task.id, before, title: task.title });
  }

  private save(change: Change): void {
    this.message.set('');
    this.changes.update((changes) => [...changes, change]);
    this.savesInAir.update((n) => n + 1);
    void this.send(change).then(
      () => {
        this.savesInAir.update((n) => n - 1);
        const readNo = this.reads + 1;
        this.changes.update((changes) =>
          changes.map((c) => (c.key === change.key ? { ...c, readNo } : c)),
        );
        void this.read((error) => this.message.set(`could not reload: ${error}`));
      },
      (error: unknown) => {
        this.savesInAir.update((n) => n - 1);
        this.decline(change.key);
        this.message.set(`could not ${describe(change)}: ${messageOf(error)}`);
      },
    );
  }

  private send(change: Change): Promise<unknown> {
    const id = change.taskId;
    switch (change.field) {
      case 'title':
        return renameTask(id, change.value);
      case 'done':
        return setDone(id, change.value);
      case 'deleted':
        return change.value ? deleteTask(id) : restoreTask(id);
    }
  }

  /** Drops a change; the next one of the same field now follows what came before it. */
  private decline(key: number): void {
    this.changes.update((changes) => {
      const index = changes.findIndex((c) => c.key === key);
      const declined = changes[index];
      const next = changes.find(
        (c, i) => i > index && c.taskId === declined.taskId && c.field === declined.field,
      );
      return changes
        .filter((c) => c !== declined)
        .map((c) => (c === next ? { ...c, before: declined.before } : c));
    });
  }

  /** Reads the list; an answer older than the one shown is ignored. */
  private async read(failed: (message: string) => void): Promise<void> {
    const readNo = ++this.reads;
    try {
      const tasks = await fetchTasks();
      if (readNo < this.server().readNo) return;
      this.server.update(({ known }) => ({
        readNo,
        known: new Map([...known, ...tasks.map((task) => [task.id, task] as const)]),
        present: new Set(tasks.map((task) => task.id)),
      }));
    } catch (error) {
      failed(messageOf(error));
    }
  }
}

function describe(change: Change): string {
  const name = `"${change.title}"`;
  switch (change.field) {
    case 'title':
      return `rename ${name}`;
    case 'done':
      return `mark ${name} ${change.value ? 'done' : 'not done'}`;
    case 'deleted':
      return `${change.value ? 'delete' : 'restore'} ${name}`;
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
