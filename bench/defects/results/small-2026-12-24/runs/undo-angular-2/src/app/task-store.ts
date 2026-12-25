import { computed, signal } from '@angular/core';
import type { Task } from '../api.js';

/** the backend's requests, as `src/api.js` gives them */
export interface TaskApi {
  fetchTasks(): Promise<Task[]>;
  renameTask(id: number, title: string): Promise<Task>;
  setDone(id: number, done: boolean): Promise<Task>;
  deleteTask(id: number): Promise<{ id: number }>;
  restoreTask(id: number): Promise<Task>;
}

/** what a change does to its task */
type Effect =
  | { readonly kind: 'title'; readonly title: string }
  | { readonly kind: 'done'; readonly done: boolean }
  | { readonly kind: 'delete' }
  | { readonly kind: 'restore'; readonly task: Task };

/** one change, made by the user or an undo, in the order they were made */
interface Change {
  readonly seq: number;
  readonly taskId: number;
  readonly effect: Effect;
  /** the title the task showed before the change, named in the messages */
  readonly label: string;
  /** for an undo, the change it takes back */
  readonly undoOf: Change | null;
}

/** how many of the latest changes Undo can take back */
const UNDO_LIMIT = 5;

/**
 * The task list: the last read of the server, the changes made on top of it (kept until declined, so what a
 * task shows is its latest choice whatever order the answers come in), and the changes Undo can take back.
 */
export class TaskStore {
  private readonly api: TaskApi;
  private seq = 0;
  private reads = 0;
  private appliedRead = 0;
  /** the list as first loaded: a task's value before a change is the history up to it applied to this */
  private anchor: Task[] | null = null;
  private readonly declined = new Set<number>();

  readonly base = signal<Task[] | null>(null);
  readonly loadError = signal<string | null>(null);
  readonly history = signal<readonly Change[]>([]);
  /** the changes Undo can take back, oldest first */
  readonly undoable = signal<readonly Change[]>([]);
  readonly inAir = signal(0);
  readonly message = signal('');
  readonly rows = computed(() => listOf(this.base(), this.history()));
  readonly undoCount = computed(() => this.undoable().length);

  constructor(api: TaskApi) {
    this.api = api;
    this.askRead();
  }

  retry(): void {
    this.loadError.set(null);
    this.askRead();
  }

  rename(task: Task, title: string): void {
    if (title === '' || title === task.title) return;
    this.record(task.id, { kind: 'title', title }, task.title, null);
  }

  mark(task: Task, done: boolean): void {
    if (done === task.done) return;
    this.record(task.id, { kind: 'done', done }, task.title, null);
  }

  remove(task: Task): void {
    this.record(task.id, { kind: 'delete' }, task.title, null);
  }

  undo(): void {
    const target = this.undoable().at(-1);
    if (target === undefined) return;
    const history = this.history();
    const before = shown(target.taskId, this.anchor, history.filter((change) => change.seq < target.seq));
    if (before === null) return;
    this.undoable.update((list) => list.slice(0, -1));
    const now = shown(target.taskId, this.base(), history) ?? before;
    this.record(target.taskId, inverse(target.effect, before), now.title, target);
  }

  private record(taskId: number, effect: Effect, label: string, undoOf: Change | null): void {
    const change: Change = { seq: ++this.seq, taskId, effect, label, undoOf };
    this.message.set('');
    this.history.update((list) => [...list, change]);
    if (undoOf === null) {
      this.undoable.update((list) => capped([...list, change]));
    }
    this.send(change);
  }

  private send(change: Change): void {
    this.inAir.update((count) => count + 1);
    this.request(change).then(
      () => {
        this.inAir.update((count) => count - 1);
        this.askRead();
      },
      (error: unknown) => this.decline(change, errorText(error)),
    );
  }

  private request(change: Change): Promise<unknown> {
    const { effect, taskId } = change;
    switch (effect.kind) {
      case 'title':
        return this.api.renameTask(taskId, effect.title);
      case 'done':
        return this.api.setDone(taskId, effect.done);
      case 'delete':
        return this.api.deleteTask(taskId);
      case 'restore':
        return this.api.restoreTask(taskId);
    }
  }

  private decline(change: Change, message: string): void {
    this.inAir.update((count) => count - 1);
    this.declined.add(change.seq);
    this.history.update((list) => list.filter((one) => one !== change));
    this.undoable.update((list) => list.filter((one) => one !== change));
    const target = change.undoOf;
    if (target !== null && !this.declined.has(target.seq)) {
      this.undoable.update((list) => capped([...list, target].sort((a, b) => a.seq - b.seq)));
    }
    this.message.set(failureText(change, message));
  }

  private askRead(): void {
    const id = ++this.reads;
    this.api.fetchTasks().then(
      (tasks) => this.readAnswered(id, tasks),
      (error: unknown) => this.readFailed(errorText(error)),
    );
  }

  private readAnswered(id: number, tasks: Task[]): void {
    if (id < this.appliedRead) return;
    this.appliedRead = id;
    this.anchor ??= tasks;
    this.loadError.set(null);
    this.base.set(tasks);
  }

  private readFailed(message: string): void {
    if (this.base() === null) {
      this.loadError.set(message);
    } else {
      this.message.set(`could not reload: ${message}`);
    }
  }
}

/** what a task shows once the effects are applied in order to the list it was read from */
function shown(id: number, base: readonly Task[] | null, history: readonly Change[]): Task | null {
  let task = base?.find((one) => one.id === id) ?? null;
  for (const change of history) {
    if (change.taskId === id) task = apply(task, change.effect);
  }
  return task;
}

function apply(task: Task | null, effect: Effect): Task | null {
  switch (effect.kind) {
    case 'title':
      return task && { ...task, title: effect.title };
    case 'done':
      return task && { ...task, done: effect.done };
    case 'delete':
      return null;
    case 'restore':
      return effect.task;
  }
}

/** the rows the page shows: every task the list or the history has, in the order of their ids */
function listOf(base: Task[] | null, history: readonly Change[]): Task[] {
  const ids = new Set((base ?? []).map((task) => task.id));
  for (const change of history) ids.add(change.taskId);
  return [...ids]
    .sort((a, b) => a - b)
    .map((id) => shown(id, base, history))
    .filter((task): task is Task => task !== null);
}

/** the effect that takes back `effect`, given what the task showed before it */
function inverse(effect: Effect, before: Task): Effect {
  switch (effect.kind) {
    case 'title':
      return { kind: 'title', title: before.title };
    case 'done':
      return { kind: 'done', done: before.done };
    case 'delete':
      return { kind: 'restore', task: before };
    case 'restore':
      return { kind: 'delete' };
  }
}

/** the five latest changes; a sixth drops the oldest for good */
function capped(list: Change[]): Change[] {
  return list.length > UNDO_LIMIT ? list.slice(list.length - UNDO_LIMIT) : list;
}

function failureText(change: Change, message: string): string {
  const label = `"${change.label}"`;
  switch (change.effect.kind) {
    case 'title':
      return `could not rename ${label}: ${message}`;
    case 'done':
      return `could not mark ${label} ${change.effect.done ? 'done' : 'not done'}: ${message}`;
    case 'delete':
      return `could not delete ${label}: ${message}`;
    case 'restore':
      return `could not restore ${label}: ${message}`;
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
