import { Service, computed, signal } from '@angular/core';
import { deleteTask, fetchTasks, renameTask, restoreTask, setDone } from '../api.js';
import type { Task } from '../api.js';

/** How many latest changes Undo can take back */
const UNDO_LIMIT = 5;

type Kind = 'rename' | 'toggle' | 'delete' | 'restore';
type Field = 'exists' | 'title' | 'done';
type Patch = { exists?: boolean; title?: string; done?: boolean };

/** What a task shows: `exists` is false for a task that is not in the list */
interface Snapshot {
  readonly exists: boolean;
  readonly title: string;
  readonly done: boolean;
}

/**
 * One change: a user's edit, or the undo of one (`undoOf` set). `status` is 'saving' while the call is in the
 * air, 'accepted' once it answered and the list is to be read again, 'declined' when it was refused.
 */
interface Entry {
  readonly seq: number;
  readonly id: number;
  readonly kind: Kind;
  readonly patch: Patch;
  readonly before: Snapshot;
  readonly undoOf: Entry | null;
  status: 'saving' | 'accepted' | 'declined';
  /** how many list reads had been asked when this change was accepted */
  readMark: number;
}

/** What the task `id` shows: the last list read, with the changes still unconfirmed laid over it in order */
function viewOf(id: number, base: readonly Task[], overlay: readonly Entry[]): Snapshot {
  const task = base.find((t) => t.id === id);
  let view: Snapshot = { exists: task !== undefined, title: task?.title ?? '', done: task?.done ?? false };
  for (const entry of overlay) {
    if (entry.id === id) view = { ...view, ...entry.patch };
  }
  return view;
}

function fieldsOf(entry: Entry): Field[] {
  return (Object.keys(entry.patch) as Field[]).filter((field) => entry.patch[field] !== undefined);
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** the change as the message names it: by the title the task showed before it */
function describe(entry: Entry): string {
  const title = entry.before.exists ? entry.before.title : (entry.undoOf?.before.title ?? '');
  switch (entry.kind) {
    case 'rename':
      return `could not rename "${title}"`;
    case 'toggle':
      return `could not mark "${title}" ${entry.patch.done ? 'done' : 'not done'}`;
    case 'delete':
      return `could not delete "${title}"`;
    case 'restore':
      return `could not restore "${title}"`;
  }
}

@Service()
export class TasksStore {
  /** the last list read that was applied */
  private readonly base = signal<readonly Task[]>([]);
  readonly loaded = signal(false);
  readonly loadError = signal<string | null>(null);

  /** every change not yet confirmed by a list read, oldest first */
  private readonly overlay = signal<readonly Entry[]>([]);
  /** the changes Undo can take back, oldest first */
  readonly stack = signal<readonly Entry[]>([]);
  readonly message = signal('');
  /** the open editors: task id to the title being typed */
  readonly editors = signal<ReadonlyMap<number, string>>(new Map());

  private readonly inAir = signal(0);
  readonly saving = computed(() => this.inAir() > 0);

  readonly rows = computed<readonly Task[]>(() => {
    const base = this.base();
    const overlay = this.overlay();
    const ids = new Set<number>([...base.map((t) => t.id), ...overlay.map((e) => e.id)]);
    return [...ids]
      .sort((a, b) => a - b)
      .flatMap((id) => {
        const view = viewOf(id, base, overlay);
        return view.exists ? [{ id, title: view.title, done: view.done }] : [];
      });
  });

  readonly doneCount = computed(() => this.rows().filter((row) => row.done).length);

  private seq = 0;
  private reads = 0;
  private lastApplied = 0;

  constructor() {
    this.read();
  }

  retry(): void {
    this.loadError.set(null);
    this.read();
  }

  startEdit(id: number): void {
    if (this.editors().has(id)) return;
    this.setEditor(id, this.viewNow(id).title);
  }

  setDraft(id: number, title: string): void {
    this.setEditor(id, title);
  }

  cancel(id: number): void {
    this.editors.update((open) => {
      const next = new Map(open);
      next.delete(id);
      return next;
    });
  }

  save(id: number): void {
    const draft = this.editors().get(id);
    if (draft === undefined) return;
    this.cancel(id);
    const before = this.viewNow(id);
    const title = draft.trim();
    if (!before.exists || title === '' || title === before.title) return;
    this.record(id, 'rename', { title }, before, null);
  }

  toggle(id: number): void {
    const before = this.viewNow(id);
    if (!before.exists) return;
    this.record(id, 'toggle', { done: !before.done }, before, null);
  }

  remove(id: number): void {
    const before = this.viewNow(id);
    if (!before.exists) return;
    this.record(id, 'delete', { exists: false }, before, null);
  }

  undo(): void {
    const top = this.stack().at(-1);
    if (top === undefined) return;
    this.stack.set(this.stack().slice(0, -1));
    const before = this.viewNow(top.id);
    switch (top.kind) {
      case 'rename':
        this.record(top.id, 'rename', { title: top.before.title }, before, top);
        return;
      case 'toggle':
        this.record(top.id, 'toggle', { done: top.before.done }, before, top);
        return;
      case 'delete':
        this.record(
          top.id,
          'restore',
          { exists: true, title: top.before.title, done: top.before.done },
          before,
          top,
        );
        return;
      case 'restore':
        return;
    }
  }

  private viewNow(id: number): Snapshot {
    return viewOf(id, this.base(), this.overlay());
  }

  private setEditor(id: number, title: string): void {
    this.editors.update((open) => new Map(open).set(id, title));
  }

  private record(id: number, kind: Kind, patch: Patch, before: Snapshot, undoOf: Entry | null): void {
    const entry: Entry = { seq: ++this.seq, id, kind, patch, before, undoOf, status: 'saving', readMark: 0 };
    this.overlay.update((overlay) => [...overlay, entry]);
    if (undoOf === null) {
      this.stack.set([...this.stack(), entry].slice(-UNDO_LIMIT));
    }
    this.message.set('');
    this.send(entry);
  }

  private send(entry: Entry): void {
    this.inAir.update((n) => n + 1);
    this.call(entry).then(
      () => {
        this.inAir.update((n) => n - 1);
        if (entry.status === 'declined') return;
        entry.status = 'accepted';
        entry.readMark = this.reads;
        this.overlay.update((overlay) => [...overlay]);
        this.read();
      },
      (err: unknown) => {
        this.inAir.update((n) => n - 1);
        this.decline(entry, errorMessage(err));
      },
    );
  }

  private call(entry: Entry): Promise<unknown> {
    switch (entry.kind) {
      case 'rename':
        return renameTask(entry.id, entry.patch.title ?? '');
      case 'toggle':
        return setDone(entry.id, entry.patch.done ?? false);
      case 'delete':
        return deleteTask(entry.id);
      case 'restore':
        return restoreTask(entry.id);
    }
  }

  /** a refused change is taken back: it leaves the overlay and the undo stack; an undo it took back is undone no more */
  private decline(entry: Entry, reason: string): void {
    entry.status = 'declined';
    this.overlay.update((overlay) => overlay.filter((e) => e !== entry));
    if (entry.undoOf === null) {
      this.stack.set(this.stack().filter((e) => e !== entry));
    } else {
      const taken = entry.undoOf;
      if (taken.status !== 'declined') {
        const restored = [...this.stack(), taken].sort((a, b) => a.seq - b.seq);
        this.stack.set(restored.slice(-UNDO_LIMIT));
      }
    }
    this.message.set(`${describe(entry)}: ${reason}`);
  }

  /** asks the list, and applies the answer if no later read has been applied */
  private read(): void {
    const seq = ++this.reads;
    fetchTasks().then(
      (list) => {
        if (seq < this.lastApplied) return;
        this.lastApplied = seq;
        this.base.set(list);
        this.loaded.set(true);
        this.loadError.set(null);
        this.settle(seq);
      },
      (err: unknown) => {
        if (seq < this.lastApplied) return;
        if (!this.loaded()) {
          this.loadError.set(errorMessage(err));
          return;
        }
        this.message.set(`could not reload: ${errorMessage(err)}`);
      },
    );
  }

  /**
   * Drops the changes the list now shows: accepted ones whose save came before this read was asked, and any
   * older change whose fields a newer one of those has already set.
   */
  private settle(seq: number): void {
    const confirmed = this.overlay().filter((e) => e.status === 'accepted' && e.readMark < seq);
    const newest = new Map<string, number>();
    for (const entry of confirmed) {
      for (const field of fieldsOf(entry)) {
        const key = `${entry.id}:${field}`;
        newest.set(key, Math.max(newest.get(key) ?? 0, entry.seq));
      }
    }
    const superseded = (entry: Entry): boolean =>
      fieldsOf(entry).every((field) => (newest.get(`${entry.id}:${field}`) ?? -1) > entry.seq);
    this.overlay.update((overlay) => overlay.filter((e) => !confirmed.includes(e) && !superseded(e)));
  }
}
