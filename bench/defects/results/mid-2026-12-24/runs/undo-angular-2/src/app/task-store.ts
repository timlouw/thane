import { Service, computed, signal } from '@angular/core';
import type { Task } from '../api.js';
import { deleteTask, fetchTasks, renameTask, restoreTask, setDone } from '../api.js';

type Edit =
  | { readonly field: 'title'; readonly value: string }
  | { readonly field: 'done'; readonly value: boolean }
  | { readonly field: 'deleted'; readonly value: boolean };

/** One change the user made: an edit of a task, or the undo of an earlier change. */
interface Change {
  readonly id: number;
  readonly edit: Edit;
  /** what the field showed before, as if the declined changes had never been made */
  before: Edit;
  /** the title the task showed when the change was made */
  readonly title: string;
  readonly undoes?: Change;
}

/** A change the last applied list may not yet hold. */
interface Pending {
  readonly change: Change;
  /** the number of the read asked once its save was accepted */
  readonly readNumber?: number;
}

type Load = { state: 'loading' } | { state: 'ready' } | { state: 'error'; message: string };

const UNDO_LIMIT = 5;

@Service()
export class TaskStore {
  private readonly loadState = signal<Load>({ state: 'loading' });
  /** the last list the server answered */
  private readonly listed = signal<ReadonlyMap<number, Task>>(new Map());
  /** every task as last heard of, so that a deleted one can be shown again */
  private readonly known = signal<ReadonlyMap<number, Task>>(new Map());
  /** in the order the changes were made */
  private readonly pending = signal<readonly Pending[]>([]);
  /** every change that was not declined, in order */
  private readonly history = signal<readonly Change[]>([]);
  private readonly inAir = signal(0);
  private readonly notice = signal('');
  private readsAsked = 0;
  private readApplied = 0;

  readonly load = this.loadState.asReadonly();
  readonly message = this.notice.asReadonly();
  readonly saving = computed(() => this.inAir() > 0);

  readonly rows = computed<Task[]>(() => {
    const deleted = new Map<number, boolean>();
    for (const { change } of this.pending()) {
      if (change.edit.field === 'deleted') deleted.set(change.id, change.edit.value);
    }
    const ids = new Set(this.listed().keys());
    for (const [id, gone] of deleted) {
      if (gone) ids.delete(id);
      else ids.add(id);
    }
    return [...ids].sort((a, b) => a - b).map((id) => this.shown(id));
  });

  readonly doneCount = computed(() => this.rows().filter((row) => row.done).length);

  private readonly undoable = computed(() => {
    let stack: Change[] = [];
    for (const change of this.history()) {
      if (change.undoes) stack = stack.filter((other) => other !== change.undoes);
      else stack = [...stack, change].slice(-UNDO_LIMIT);
    }
    return stack;
  });
  readonly undoCount = computed(() => this.undoable().length);

  constructor() {
    this.read(false);
  }

  retry(): void {
    this.loadState.set({ state: 'loading' });
    this.read(false);
  }

  toggle(id: number, done: boolean): void {
    const task = this.shown(id);
    this.make({ id, edit: { field: 'done', value: done }, before: { field: 'done', value: task.done }, title: task.title });
  }

  remove(id: number): void {
    this.make({
      id,
      edit: { field: 'deleted', value: true },
      before: { field: 'deleted', value: false },
      title: this.shown(id).title,
    });
  }

  rename(id: number, typed: string): void {
    const title = typed.trim();
    const before = this.shown(id).title;
    if (!title || title === before) return;
    this.make({ id, edit: { field: 'title', value: title }, before: { field: 'title', value: before }, title: before });
  }

  undo(): void {
    const target = this.undoable().at(-1);
    if (!target) return;
    const { id, edit } = target;
    const task = this.shown(id);
    const current: Edit =
      edit.field === 'title'
        ? { field: 'title', value: task.title }
        : edit.field === 'done'
          ? { field: 'done', value: task.done }
          : { field: 'deleted', value: edit.value };
    this.make({ id, edit: target.before, before: current, title: task.title, undoes: target });
  }

  /** what a task shows, deleted or not */
  private shown(id: number): Task {
    let task = (this.listed().get(id) ?? this.known().get(id))!;
    for (const { change } of this.pending()) {
      if (change.id === id) task = apply(task, change.edit);
    }
    return task;
  }

  private make(change: Change): void {
    this.notice.set('');
    this.history.update((history) => [...history, change]);
    this.pending.update((pending) => [...pending, { change }]);
    this.inAir.update((count) => count + 1);
    save(change).then(
      () => this.accepted(change),
      (error: unknown) => this.declined(change, error),
    );
  }

  private accepted(change: Change): void {
    this.inAir.update((count) => count - 1);
    const readNumber = this.readsAsked + 1;
    this.pending.update((pending) =>
      pending.map((entry) => (entry.change === change ? { change, readNumber } : entry)),
    );
    this.read(true);
  }

  private declined(change: Change, error: unknown): void {
    this.inAir.update((count) => count - 1);
    this.notice.set(`could not ${describe(change)}: ${messageOf(error)}`);
    const history = this.history();
    const next = history
      .slice(history.indexOf(change) + 1)
      .find((other) => other.id === change.id && other.edit.field === change.edit.field);
    if (next) next.before = change.before;
    this.history.set(history.filter((other) => other !== change));
    this.pending.update((pending) => pending.filter((entry) => entry.change !== change));
    this.settle();
  }

  private read(afterSave: boolean): void {
    const number = ++this.readsAsked;
    fetchTasks().then(
      (tasks) => {
        // A list asked before the one already shown is out of date.
        if (number < this.readApplied) return;
        this.readApplied = number;
        const listed = new Map(tasks.map((task) => [task.id, task]));
        this.listed.set(listed);
        this.known.update((known) => new Map([...known, ...listed]));
        this.loadState.set({ state: 'ready' });
        this.settle();
      },
      (error: unknown) => {
        if (afterSave) this.notice.set(`could not reload: ${messageOf(error)}`);
        else this.loadState.set({ state: 'error', message: messageOf(error) });
      },
    );
  }

  /**
   * Lets go of the changes the applied list holds. One stays while an earlier change of the same field is
   * not yet held, so that the latest choice keeps showing.
   */
  private settle(): void {
    const waiting = new Set<string>();
    const known = new Map(this.known());
    const kept = this.pending().filter(({ change, readNumber }) => {
      const key = `${change.id}:${change.edit.field}`;
      if (!waiting.has(key) && readNumber !== undefined && readNumber <= this.readApplied) {
        // A list without the task says nothing of its fields: remember what was saved.
        const task = known.get(change.id);
        if (task && !this.listed().has(change.id)) known.set(change.id, apply(task, change.edit));
        return false;
      }
      waiting.add(key);
      return true;
    });
    this.known.set(known);
    this.pending.set(kept);
  }
}

function apply(task: Task, edit: Edit): Task {
  switch (edit.field) {
    case 'title':
      return { ...task, title: edit.value };
    case 'done':
      return { ...task, done: edit.value };
    case 'deleted':
      return task;
  }
}

function save({ id, edit }: Change): Promise<unknown> {
  switch (edit.field) {
    case 'title':
      return renameTask(id, edit.value);
    case 'done':
      return setDone(id, edit.value);
    case 'deleted':
      return edit.value ? deleteTask(id) : restoreTask(id);
  }
}

function describe({ edit, title }: Change): string {
  const name = `"${title}"`;
  switch (edit.field) {
    case 'title':
      return `rename ${name}`;
    case 'done':
      return `mark ${name} ${edit.value ? 'done' : 'not done'}`;
    case 'deleted':
      return `${edit.value ? 'delete' : 'restore'} ${name}`;
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
