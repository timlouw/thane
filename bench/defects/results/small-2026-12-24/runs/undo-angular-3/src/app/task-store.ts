import { Service, computed, signal } from '@angular/core';
import { deleteTask, fetchTasks, renameTask, restoreTask, setDone, type Task } from '../api.js';

/** The changes a save sets on a task: only the fields it changes */
type Patch = { title?: string; done?: boolean; present?: boolean };

/**
 * One change, or one undo, on the log. A change stays in the log while it is on the page, and while it can be
 * taken back; an undo is logged the same way and cannot be taken back itself.
 */
type Op = {
  seq: number;
  taskId: number;
  patch: Patch;
  /** the task as it showed just before this change (for an undo: just before the undo) */
  before: Task;
  /** for an undo: the seq of the change it takes back */
  undoOf: number | null;
  /** a change an undo has taken back */
  undone: boolean;
  /** a change pushed out of the five that can be taken back: it stays on the page, for good */
  dropped: boolean;
  save: 'pending' | 'accepted';
  /** clock value when the save was accepted, 0 while it is in the air */
  settled: number;
  /** the list read after the save has arrived: the server's list now shows this change */
  released: boolean;
};

/** how many changes Undo can take back */
const KEPT = 5;

/** The task rows as the page shows them: the last list read, with the changes not yet read back laid over it */
function view(snapshot: readonly Task[], log: readonly Op[]): Task[] {
  const ids = new Set([...snapshot.map((task) => task.id), ...log.map((op) => op.taskId)]);
  const rows: Task[] = [];
  for (const id of ids) {
    const start = snapshot.find((task) => task.id === id);
    let row = { id, title: start?.title ?? '', done: start?.done ?? false, present: start !== undefined };
    for (const op of log) {
      if (op.taskId !== id || op.undone || op.released) continue;
      row = { ...row, ...op.patch };
    }
    if (row.present) rows.push({ id, title: row.title, done: row.done });
  }
  return rows.sort((a, b) => a.id - b.id);
}

/** the changes Undo can take back, oldest first */
function undoable(log: readonly Op[]): Op[] {
  return log.filter((op) => op.undoOf === null && !op.undone && !op.dropped);
}

/** drops the oldest changes past the five that can be taken back; they stay on the page */
function keepFive(log: readonly Op[]): Op[] {
  const excess = Math.max(0, undoable(log).length - KEPT);
  const dropping = new Set(undoable(log).slice(0, excess).map((op) => op.seq));
  return log.map((op) => (dropping.has(op.seq) ? { ...op, dropped: true } : op));
}

function withChange(log: readonly Op[], seq: number, change: Partial<Op>): Op[] {
  return log.map((op) => (op.seq === seq ? { ...op, ...change } : op));
}

function request(op: Op): Promise<unknown> {
  const { taskId: id, patch } = op;
  if (patch.present === false) return deleteTask(id);
  if (patch.present === true) return restoreTask(id);
  if (patch.title !== undefined) return renameTask(id, patch.title);
  return setDone(id, patch.done === true);
}

/** what the undo of a change sets: the field it changed, back to what it showed before */
function undoPatch(change: Op): Patch {
  const { before, patch } = change;
  if (patch.present === false) return { present: true, title: before.title, done: before.done };
  if (patch.title !== undefined) return { title: before.title };
  return { done: before.done };
}

function failure(op: Op, reason: string): string {
  const title = op.before.title;
  const { patch } = op;
  if (patch.present === false) return `could not delete "${title}": ${reason}`;
  if (patch.present === true) return `could not restore "${title}": ${reason}`;
  if (patch.title !== undefined) return `could not rename "${title}": ${reason}`;
  return `could not mark "${title}" ${patch.done === true ? 'done' : 'not done'}: ${reason}`;
}

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The task list: the last list read from the server, the changes on it, and the undo log */
@Service()
export class TaskStore {
  private readonly snapshot = signal<Task[]>([]);
  private readonly log = signal<Op[]>([]);
  private clock = 0;
  /** the sequence number of the latest list read that was asked */
  private asked = 0;
  /** the sequence number of the latest list read that was shown */
  private applied = 0;

  readonly loaded = signal(false);
  readonly loadError = signal<string | null>(null);
  readonly message = signal('');

  readonly rows = computed(() => view(this.snapshot(), this.log()));
  readonly undoCount = computed(() => undoable(this.log()).length);
  readonly saving = computed(() => this.log().some((op) => op.save === 'pending'));
  readonly doneCount = computed(() => this.rows().filter((task) => task.done).length);

  /** asks for the tasks; used at start and by the retry after a failed first load */
  load(): void {
    this.loaded.set(false);
    this.loadError.set(null);
    const seq = ++this.asked;
    fetchTasks().then(
      (list) => {
        if (seq <= this.applied) return;
        this.applied = seq;
        this.snapshot.set(list);
        this.loaded.set(true);
      },
      (error: unknown) => this.loadError.set(reason(error)),
    );
  }

  rename(task: Task, title: string): void {
    this.record(task, { title });
  }

  setDone(task: Task, done: boolean): void {
    this.record(task, { done });
  }

  remove(task: Task): void {
    this.record(task, { present: false });
  }

  undo(): void {
    const last = undoable(this.log()).at(-1);
    if (!last) return;
    this.message.set('');
    const shown = this.rows().find((task) => task.id === last.taskId) ?? last.before;
    const seq = ++this.clock;
    const undo: Op = {
      seq,
      taskId: last.taskId,
      patch: undoPatch(last),
      before: shown,
      undoOf: last.seq,
      undone: false,
      dropped: false,
      save: 'pending',
      settled: 0,
      released: false,
    };
    this.log.update((log) => [...withChange(log, last.seq, { undone: true }), undo]);
    this.send(undo);
  }

  private record(before: Task, patch: Patch): void {
    this.message.set('');
    const op: Op = {
      seq: ++this.clock,
      taskId: before.id,
      patch,
      before,
      undoOf: null,
      undone: false,
      dropped: false,
      save: 'pending',
      settled: 0,
      released: false,
    };
    this.log.update((log) => keepFive([...log, op]));
    this.send(op);
  }

  private send(op: Op): void {
    request(op).then(
      () => this.accepted(op.seq),
      (error: unknown) => this.declined(op.seq, reason(error)),
    );
  }

  private accepted(seq: number): void {
    const settled = ++this.clock;
    this.log.update((log) => withChange(log, seq, { save: 'accepted', settled }));
    this.reread();
  }

  private declined(seq: number, why: string): void {
    const op = this.log().find((one) => one.seq === seq);
    if (!op) return;
    this.message.set(failure(op, why));
    const others = this.log().filter((one) => one.seq !== seq);
    if (op.undoOf === null) {
      this.log.set(others);
      return;
    }
    // A declined undo: the change it took back is in the undo log again, in its place
    const undone = op.undoOf;
    this.log.set(keepFive(withChange(others, undone, { undone: false })));
  }

  /** asks for the list again; the changes saved before this ask leave the overlay once it is shown */
  private reread(): void {
    const issued = ++this.clock;
    const seq = ++this.asked;
    fetchTasks().then(
      (list) => {
        if (seq <= this.applied) return;
        this.applied = seq;
        this.snapshot.set(list);
        this.log.update((log) =>
          log.map((op) => (op.save === 'accepted' && op.settled < issued ? { ...op, released: true } : op)),
        );
      },
      (error: unknown) => this.message.set(`could not reload: ${reason(error)}`),
    );
  }
}
