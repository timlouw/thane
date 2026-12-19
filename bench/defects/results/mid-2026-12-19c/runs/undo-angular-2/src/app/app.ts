import { Component, computed, signal } from '@angular/core';
import { deleteTask, fetchTasks, renameTask, restoreTask, setDone } from '../api.js';

type Task = { id: number; title: string; done: boolean };

type Op =
  | { kind: 'rename'; id: number; title: string }
  | { kind: 'done'; id: number; done: boolean }
  | { kind: 'delete'; id: number }
  | { kind: 'restore'; id: number; task: Task };

type Entry = {
  key: number;
  op: Op;
  inverse: Op | null;
  titleBefore: string;
  accepted: boolean;
  acceptedAt: number;
  absorbed: boolean;
};

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

@Component({
  selector: 'app-root',
  template: `
    <div data-testid="tasks">
      @if (state() === 'loading') {
        loading tasks
      } @else if (state() === 'error') {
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
                (click)="toggle(t, $event)"
              />
              <button type="button" data-testid="edit" (click)="edit(t)">edit</button>
              <button type="button" data-testid="delete" (click)="remove(t)">delete</button>
              @if (drafts()[t.id] !== undefined) {
                <span>
                  <input
                    data-testid="title-input"
                    aria-label="title"
                    [value]="drafts()[t.id]"
                    (input)="setDraft(t.id, $event)"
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
    <p data-testid="count">{{ doneCount() }} of {{ rows().length }} done</p>
    <button type="button" data-testid="undo" [disabled]="stack().length === 0" (click)="undo()">
      Undo ({{ stack().length }})
    </button>
    <p data-testid="saving">{{ inAir() > 0 ? 'saving' : '' }}</p>
    <p data-testid="message">{{ message() }}</p>
  `,
})
export class App {
  private readonly state = signal<'loading' | 'error' | 'ready'>('loading');
  private readonly loadError = signal('');
  private readonly base = signal<Task[]>([]);
  private readonly entries = signal<Entry[]>([]);
  protected readonly drafts = signal<Record<number, string>>({});
  protected readonly message = signal('');
  protected readonly inAir = signal(0);

  private fetchCounter = 0;
  private appliedSeq = 0;
  private keyCounter = 0;

  protected readonly rows = computed(() => {
    let list = this.base().map((t) => ({ ...t }));
    for (const e of this.entries()) {
      if (e.absorbed) continue;
      list = this.apply(list, e.op);
    }
    return list.sort((a, b) => a.id - b.id);
  });

  protected readonly doneCount = computed(() => this.rows().filter((t) => t.done).length);

  protected readonly stack = computed(() => {
    const s: Entry[] = [];
    for (const e of this.entries()) {
      if (e.inverse === null) {
        s.pop();
      } else {
        s.push(e);
        if (s.length > 5) s.shift();
      }
    }
    return s;
  });

  constructor() {
    this.startFetch();
  }

  private apply(list: Task[], op: Op): Task[] {
    switch (op.kind) {
      case 'rename':
        return list.map((t) => (t.id === op.id ? { ...t, title: op.title } : t));
      case 'done':
        return list.map((t) => (t.id === op.id ? { ...t, done: op.done } : t));
      case 'delete':
        return list.filter((t) => t.id !== op.id);
      case 'restore':
        return list.some((t) => t.id === op.id) ? list : [...list, { ...op.task }];
    }
  }

  private startFetch(): void {
    const seq = ++this.fetchCounter;
    fetchTasks().then(
      (tasks) => {
        if (seq <= this.appliedSeq) return;
        this.appliedSeq = seq;
        this.base.set(tasks.map((t) => ({ ...t })));
        this.entries.update((es) =>
          es.map((e) => (e.accepted && e.acceptedAt < seq ? { ...e, absorbed: true } : e)),
        );
        this.state.set('ready');
      },
      (e: unknown) => {
        if (seq <= this.appliedSeq) return;
        if (this.state() === 'ready') {
          this.message.set(`could not reload: ${errorText(e)}`);
        } else {
          this.loadError.set(errorText(e));
          this.state.set('error');
        }
      },
    );
  }

  protected retry(): void {
    this.state.set('loading');
    this.startFetch();
  }

  private send(op: Op): Promise<unknown> {
    switch (op.kind) {
      case 'rename':
        return renameTask(op.id, op.title);
      case 'done':
        return setDone(op.id, op.done);
      case 'delete':
        return deleteTask(op.id);
      case 'restore':
        return restoreTask(op.id);
    }
  }

  private failText(entry: Entry, m: string): string {
    const t = entry.titleBefore;
    const op = entry.op;
    switch (op.kind) {
      case 'rename':
        return `could not rename "${t}": ${m}`;
      case 'done':
        return `could not mark "${t}" ${op.done ? 'done' : 'not done'}: ${m}`;
      case 'delete':
        return `could not delete "${t}": ${m}`;
      case 'restore':
        return `could not restore "${t}": ${m}`;
    }
  }

  private commit(op: Op, inverse: Op | null, titleBefore: string): void {
    const entry: Entry = {
      key: ++this.keyCounter,
      op,
      inverse,
      titleBefore,
      accepted: false,
      acceptedAt: 0,
      absorbed: false,
    };
    this.message.set('');
    this.entries.update((es) => [...es, entry]);
    this.inAir.update((n) => n + 1);
    this.send(op).then(
      () => {
        this.inAir.update((n) => n - 1);
        this.entries.update((es) =>
          es.map((e) =>
            e.key === entry.key ? { ...e, accepted: true, acceptedAt: this.fetchCounter } : e,
          ),
        );
        this.startFetch();
      },
      (err: unknown) => {
        this.inAir.update((n) => n - 1);
        this.entries.update((es) => es.filter((e) => e.key !== entry.key));
        this.message.set(this.failText(entry, errorText(err)));
      },
    );
  }

  protected toggle(t: Task, ev: Event): void {
    ev.preventDefault();
    this.commit(
      { kind: 'done', id: t.id, done: !t.done },
      { kind: 'done', id: t.id, done: t.done },
      t.title,
    );
  }

  protected remove(t: Task): void {
    this.commit({ kind: 'delete', id: t.id }, { kind: 'restore', id: t.id, task: { ...t } }, t.title);
  }

  protected edit(t: Task): void {
    if (this.drafts()[t.id] !== undefined) return;
    this.drafts.update((d) => ({ ...d, [t.id]: t.title }));
  }

  protected setDraft(id: number, ev: Event): void {
    const value = (ev.target as HTMLInputElement).value;
    this.drafts.update((d) => ({ ...d, [id]: value }));
  }

  protected cancel(id: number): void {
    this.closeEditor(id);
  }

  private closeEditor(id: number): void {
    this.drafts.update((d) => {
      const { [id]: _removed, ...rest } = d;
      return rest;
    });
  }

  protected save(t: Task): void {
    const title = (this.drafts()[t.id] ?? '').trim();
    this.closeEditor(t.id);
    if (title === '' || title === t.title) return;
    this.commit(
      { kind: 'rename', id: t.id, title },
      { kind: 'rename', id: t.id, title: t.title },
      t.title,
    );
  }

  protected undo(): void {
    const top = this.stack().at(-1);
    if (!top?.inverse) return;
    const op = top.inverse;
    const shown = this.rows().find((t) => t.id === op.id);
    const title = op.kind === 'restore' ? op.task.title : (shown?.title ?? top.titleBefore);
    this.commit(op, null, title);
  }
}
