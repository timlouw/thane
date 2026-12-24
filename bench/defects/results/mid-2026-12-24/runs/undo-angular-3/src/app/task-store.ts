import { Service, computed, signal } from '@angular/core';
import { deleteTask, fetchTasks, renameTask, restoreTask, setDone } from '../api.js';
import type { Task } from '../api.js';

type Edit =
  | { field: 'title'; value: string }
  | { field: 'done'; value: boolean }
  | { field: 'present'; value: boolean };

/** One click that is saved on the server: a change the user made, or an undo of one. */
type Change = Edit & {
  seq: number;
  id: number;
  /** what the task showed for this field when the change was made */
  before: string | boolean;
  /** the change of the same field that was showing then */
  prev: number | null;
  /** the change this one takes back, when it is an undo */
  undoes: number | null;
  status: 'pending' | 'accepted' | 'declined';
  /** the first read that is sure to include this change */
  readAt: number | null;
};

type Shown = Task & { present: boolean };

const UNDO_LIMIT = 5;

@Service()
export class TaskStore {
  readonly status = signal<'loading' | 'ready' | 'error'>('loading');
  readonly loadError = signal('');
  readonly message = signal('');

  /** every change ever made, in order */
  private readonly log = signal<readonly Change[]>([]);
  /** the last list read from the server */
  private readonly base = signal<readonly Task[]>([]);
  /** what is known of every task ever read, so that a deleted one can be brought back */
  private readonly known = signal<ReadonlyMap<number, Task>>(new Map());
  private readonly shownRead = signal(0);
  private reads = 0;

  private readonly states = computed(() => {
    const states = new Map<number, Shown>();
    for (const task of this.known().values()) states.set(task.id, { ...task, present: false });
    for (const task of this.base()) states.set(task.id, { ...task, present: true });
    const retired = this.retired();
    for (const change of this.log()) {
      const state = states.get(change.id);
      if (state && change.status !== 'declined' && !retired.has(change.seq)) {
        states.set(change.id, apply(state, change));
      }
    }
    return states;
  });

  /**
   * Changes the server's list now speaks for. One stays on top of the list while an earlier change of the same
   * value is still waiting, so that the earlier one cannot show over it.
   */
  private readonly retired = computed(() => {
    const shown = this.shownRead();
    const waiting = new Set<string>();
    const retired = new Set<number>();
    for (const change of this.log()) {
      if (change.status === 'declined') continue;
      const key = `${change.id}:${change.field}`;
      if (change.readAt !== null && change.readAt <= shown && !waiting.has(key)) {
        retired.add(change.seq);
      } else {
        waiting.add(key);
      }
    }
    return retired;
  });

  readonly tasks = computed<Task[]>(() =>
    [...this.states().values()].filter((task) => task.present).sort((a, b) => a.id - b.id),
  );

  readonly doneCount = computed(() => this.tasks().filter((task) => task.done).length);

  readonly saving = computed(() => this.log().some((change) => change.status === 'pending'));

  /** The changes Undo can take back, oldest first: the clicks replayed as if no declined one was made. */
  readonly undoable = computed(() => {
    let stack: Change[] = [];
    for (const change of this.log()) {
      if (change.status === 'declined') continue;
      if (change.undoes === null) {
        stack = [...stack, change].slice(-UNDO_LIMIT);
      } else {
        stack = stack.filter((one) => one.seq !== change.undoes);
      }
    }
    return stack;
  });

  constructor() {
    void this.load();
  }

  retry(): void {
    this.status.set('loading');
    void this.load();
  }

  toggle(id: number): void {
    const task = this.states().get(id);
    if (task) this.make(id, { field: 'done', value: !task.done }, null);
  }

  remove(id: number): void {
    this.make(id, { field: 'present', value: false }, null);
  }

  rename(id: number, title: string): void {
    const value = title.trim();
    const task = this.states().get(id);
    if (task && value && value !== task.title) this.make(id, { field: 'title', value }, null);
  }

  undo(): void {
    const change = this.undoable().at(-1);
    if (!change) return;
    // A value that came from a change declined since was never there: look past it.
    let before = change.before;
    let prev = change.prev;
    while (prev !== null) {
      const earlier: Change = this.log()[prev];
      if (earlier.status !== 'declined') break;
      before = earlier.before;
      prev = earlier.prev;
    }
    this.make(change.id, { field: change.field, value: before } as Edit, change.seq);
  }

  private make(id: number, edit: Edit, undoes: number | null): void {
    const task = this.states().get(id);
    if (!task) return;
    const prev = [...this.log()].reverse().find(
      (one) => one.id === id && one.field === edit.field && one.status !== 'declined',
    );
    const change: Change = {
      ...edit,
      seq: this.log().length,
      id,
      before: task[edit.field],
      prev: prev?.seq ?? null,
      undoes,
      status: 'pending',
      readAt: null,
    };
    this.message.set('');
    this.log.update((log) => [...log, change]);
    void this.save(change, task.title);
  }

  private async save(change: Change, title: string): Promise<void> {
    try {
      await send(change);
    } catch (error) {
      this.settle(change.seq, 'declined', null);
      this.message.set(`could not ${describe(change, title)}: ${reason(error)}`);
      return;
    }
    const read = ++this.reads;
    this.settle(change.seq, 'accepted', read);
    try {
      this.show(await fetchTasks(), read);
    } catch (error) {
      this.message.set(`could not reload: ${reason(error)}`);
    }
  }

  private settle(seq: number, status: Change['status'], readAt: number | null): void {
    this.log.update((log) =>
      log.map((change) => (change.seq === seq ? { ...change, status, readAt } : change)),
    );
  }

  private async load(): Promise<void> {
    const read = ++this.reads;
    try {
      this.show(await fetchTasks(), read);
      this.status.set('ready');
    } catch (error) {
      this.loadError.set(reason(error));
      this.status.set('error');
    }
  }

  private show(tasks: Task[], read: number): void {
    // An answer older than the one on the page says nothing new.
    if (read < this.shownRead()) return;
    const known = new Map(this.known());
    const listed = new Set(tasks.map((task) => task.id));
    const retired = this.retired();
    // A task that left the list keeps the saved changes the list never showed.
    for (const change of this.log()) {
      const task = known.get(change.id);
      if (task && !listed.has(change.id) && change.status === 'accepted' && !retired.has(change.seq)) {
        const { id, title, done } = apply({ ...task, present: false }, change);
        known.set(id, { id, title, done });
      }
    }
    for (const task of tasks) known.set(task.id, task);
    this.known.set(known);
    this.base.set(tasks);
    this.shownRead.set(read);
  }
}

function apply(task: Shown, edit: Edit): Shown {
  return { ...task, [edit.field]: edit.value };
}

function send(change: Change): Promise<unknown> {
  switch (change.field) {
    case 'title':
      return renameTask(change.id, change.value);
    case 'done':
      return setDone(change.id, change.value);
    case 'present':
      return change.value ? restoreTask(change.id) : deleteTask(change.id);
  }
}

function describe(change: Change, title: string): string {
  switch (change.field) {
    case 'title':
      return `rename "${title}"`;
    case 'done':
      return `mark "${title}" ${change.value ? 'done' : 'not done'}`;
    case 'present':
      return `${change.value ? 'restore' : 'delete'} "${title}"`;
  }
}

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
