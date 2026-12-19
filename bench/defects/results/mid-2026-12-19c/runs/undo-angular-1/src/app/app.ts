import { Component, computed, signal } from '@angular/core';
import { deleteTask, fetchTasks, renameTask, restoreTask, setDone } from '../api.js';

type Task = { id: number; title: string; done: boolean };
type Kind = 'rename' | 'done' | 'delete' | 'restore';
type Field = 'title' | 'done' | 'present';

interface Change {
  seq: number;
  kind: Kind;
  /** the change this one takes back, if it is an undo */
  undoOf: Change | null;
  id: number;
  title: string;
  done: boolean;
  /** the task as it showed before the change (for a restore: as it was when deleted) */
  before: Task;
  status: 'air' | 'accepted' | 'declined';
  acceptedAt: number;
  settled: boolean;
}

const fieldOf = (c: Change): Field => (c.kind === 'rename' ? 'title' : c.kind === 'done' ? 'done' : 'present');

function superseded(c: Change, all: Change[]): boolean {
  const f = fieldOf(c);
  return all.some((d) => d.seq > c.seq && d.id === c.id && fieldOf(d) === f);
}

function apply(base: Task[], changes: Change[], all: Change[]): Task[] {
  const map = new Map<number, Task>(base.map((t) => [t.id, { ...t }]));
  for (const c of changes) {
    if (superseded(c, all)) continue;
    const t = map.get(c.id);
    if (c.kind === 'rename' && t) t.title = c.title;
    else if (c.kind === 'done' && t) t.done = c.done;
    else if (c.kind === 'delete') map.delete(c.id);
    else if (c.kind === 'restore' && !t) map.set(c.id, { ...c.before });
  }
  return [...map.values()].sort((a, b) => a.id - b.id);
}

const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));

@Component({
  selector: 'app-root',
  template: `
    <div data-testid="tasks">
      @if (load() === 'loading') {
        loading tasks
      } @else if (load() === 'error') {
        tasks error: {{ loadError() }}
        <button type="button" data-testid="retry" (click)="retry()">retry</button>
      } @else if (rows().length === 0) {
        no tasks
      } @else {
        <ul>
          @for (t of rows(); track t.id) {
            <li>
              <span data-testid="task">{{ t.title }}{{ t.done ? ' (done)' : '' }}</span>
              <input
                type="checkbox"
                data-testid="done"
                aria-label="done"
                [checked]="t.done"
                (change)="toggle(t)"
              />
              <button type="button" data-testid="edit" (click)="edit(t)">edit</button>
              <button type="button" data-testid="delete" (click)="remove(t)">delete</button>
              @if (editors()[t.id] !== undefined) {
                <span>
                  <input
                    data-testid="title-input"
                    aria-label="title"
                    [value]="editors()[t.id]"
                    (input)="draft(t.id, $event)"
                    (keydown.enter)="save(t)"
                    (keydown.escape)="cancel(t.id)"
                  />
                  <button type="button" data-testid="save" (click)="save(t)">save</button>
                  <button type="button" data-testid="cancel" (click)="cancel(t.id)">cancel</button>
                </span>
              }
            </li>
          }
        </ul>
      }
    </div>
    <button type="button" data-testid="undo" [disabled]="stack().length === 0" (click)="undo()">
      Undo ({{ stack().length }})
    </button>
    <p data-testid="saving">{{ saving() ? 'saving' : '' }}</p>
    <p data-testid="message">{{ message() }}</p>
    <p data-testid="count">{{ doneCount() }} of {{ rows().length }} done</p>
  `,
})
export class App {
  protected readonly load = signal<'loading' | 'error' | 'ok'>('loading');
  protected readonly loadError = signal('');
  private readonly base = signal<Task[]>([]);
  private readonly history = signal<Change[]>([]);
  protected readonly message = signal('');
  protected readonly editors = signal<Record<number, string>>({});

  private seq = 0;
  private tick = 0;
  private applied = 0;

  protected readonly rows = computed(() => {
    const live = this.history().filter((c) => c.status !== 'declined');
    return apply(
      this.base(),
      live.filter((c) => !c.settled),
      live,
    );
  });
  protected readonly doneCount = computed(() => this.rows().filter((t) => t.done).length);
  protected readonly saving = computed(() => this.history().some((c) => c.status === 'air'));
  protected readonly stack = computed(() => {
    let s: Change[] = [];
    for (const c of this.history()) {
      if (c.status === 'declined') continue;
      if (c.undoOf) {
        const target = c.undoOf;
        s = s.filter((x) => x !== target);
      } else {
        s = [...s, c].slice(-5);
      }
    }
    return s;
  });

  constructor() {
    this.loadFirst();
  }

  private loadFirst(): void {
    this.load.set('loading');
    fetchTasks().then(
      (ts) => {
        this.base.set(ts);
        this.load.set('ok');
      },
      (e: unknown) => {
        this.loadError.set(errorMessage(e));
        this.load.set('error');
      },
    );
  }

  protected retry(): void {
    this.loadFirst();
  }

  private find(id: number): Task | undefined {
    return this.rows().find((t) => t.id === id);
  }

  private make(kind: Kind, before: Task, patch: Partial<Change>): void {
    const change: Change = {
      seq: ++this.seq,
      kind,
      undoOf: null,
      id: before.id,
      title: before.title,
      done: before.done,
      before,
      status: 'air',
      acceptedAt: 0,
      settled: false,
      ...patch,
    };
    this.message.set('');
    this.history.update((h) => [...h, change]);
    const call: Promise<unknown> =
      kind === 'rename'
        ? renameTask(change.id, change.title)
        : kind === 'done'
          ? setDone(change.id, change.done)
          : kind === 'delete'
            ? deleteTask(change.id)
            : restoreTask(change.id);
    call.then(
      () => this.accepted(change),
      (e: unknown) => this.declined(change, errorMessage(e)),
    );
  }

  private patch(change: Change, p: Partial<Change>): void {
    this.history.update((h) => h.map((c) => (c.seq === change.seq ? { ...c, ...p } : c)));
  }

  private accepted(change: Change): void {
    this.patch(change, { status: 'accepted', acceptedAt: ++this.tick });
    const at = ++this.tick;
    fetchTasks().then(
      (ts) => {
        if (at < this.applied) return;
        this.applied = at;
        this.base.set(ts);
        this.settle(at);
      },
      (e: unknown) => {
        this.message.set(`could not reload: ${errorMessage(e)}`);
        if (at < this.applied) return;
        const covered = this.history().filter((c) => c.status === 'accepted' && !c.settled && c.acceptedAt < at);
        const live = this.history().filter((c) => c.status !== 'declined');
        this.base.update((b) => apply(b, covered, live));
        this.settle(at);
      },
    );
  }

  private settle(at: number): void {
    this.history.update((h) =>
      h.map((c) => (c.status === 'accepted' && !c.settled && c.acceptedAt < at ? { ...c, settled: true } : c)),
    );
  }

  private declined(change: Change, m: string): void {
    this.patch(change, { status: 'declined' });
    const name = change.before.title;
    const what =
      change.kind === 'rename'
        ? `rename "${name}"`
        : change.kind === 'done'
          ? `mark "${name}" ${change.done ? 'done' : 'not done'}`
          : change.kind === 'delete'
            ? `delete "${name}"`
            : `restore "${name}"`;
    this.message.set(`could not ${what}: ${m}`);
  }

  protected toggle(t: Task): void {
    this.make('done', t, { done: !t.done });
  }

  protected remove(t: Task): void {
    this.make('delete', t, {});
  }

  protected edit(t: Task): void {
    this.editors.update((e) => (e[t.id] === undefined ? { ...e, [t.id]: t.title } : e));
  }

  protected draft(id: number, ev: Event): void {
    const value = (ev.target as HTMLInputElement).value;
    this.editors.update((e) => ({ ...e, [id]: value }));
  }

  protected cancel(id: number): void {
    this.editors.update((e) => {
      const { [id]: _drop, ...rest } = e;
      return rest;
    });
  }

  protected save(t: Task): void {
    const text = (this.editors()[t.id] ?? '').trim();
    this.cancel(t.id);
    const current = this.find(t.id);
    if (!current || text === '' || text === current.title) return;
    this.make('rename', current, { title: text });
  }

  protected undo(): void {
    const target = this.stack().at(-1);
    if (!target) return;
    const current = this.find(target.id) ?? target.before;
    if (target.kind === 'rename') this.make('rename', current, { title: target.before.title, undoOf: target });
    else if (target.kind === 'done') this.make('done', current, { done: target.before.done, undoOf: target });
    else if (target.kind === 'delete') this.make('restore', target.before, { undoOf: target });
    else this.make('delete', current, { undoOf: target });
  }
}
