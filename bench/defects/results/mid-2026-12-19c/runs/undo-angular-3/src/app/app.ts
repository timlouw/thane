import { Component, computed, signal } from '@angular/core';
import { deleteTask, fetchTasks, renameTask, restoreTask, setDone } from '../api.js';

interface Task {
  id: number;
  title: string;
  done: boolean;
}

interface Op {
  seq: number;
  kind: 'rename' | 'done' | 'delete' | 'restore';
  id: number;
  title: string;
  done: boolean;
  snapshot: Task;
  label: string;
  state: 'air' | 'accepted';
  fetchSeq: number;
  undoes: Op | null;
}

function project(base: Task[], ops: Op[]): Task[] {
  const map = new Map<number, Task>();
  for (const t of base) map.set(t.id, { ...t });
  for (const op of ops) {
    const t = map.get(op.id);
    if (op.kind === 'delete') map.delete(op.id);
    else if (op.kind === 'restore') {
      if (!t) map.set(op.id, { ...op.snapshot });
    } else if (t) {
      if (op.kind === 'rename') t.title = op.title;
      else t.done = op.done;
    }
  }
  return [...map.values()].sort((a, b) => a.id - b.id);
}

@Component({
  selector: 'app-root',
  template: `
    <div data-testid="tasks">
      @if (status() === 'loading') {
        loading tasks
      } @else if (status() === 'error') {
        tasks error: {{ loadError() }}
        <button type="button" data-testid="retry" (click)="load()">retry</button>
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
                (click)="toggle(t)"
              />
              <button type="button" data-testid="edit" (click)="edit(t)">edit</button>
              <button type="button" data-testid="delete" (click)="remove(t)">delete</button>
              @if (editing()[t.id] !== undefined) {
                <input
                  data-testid="title-input"
                  aria-label="title"
                  [value]="editing()[t.id]"
                  (input)="typed(t.id, $event)"
                  (keydown.enter)="save(t)"
                  (keydown.escape)="cancel(t.id)"
                />
                <button type="button" data-testid="save" (click)="save(t)">save</button>
                <button type="button" data-testid="cancel" (click)="cancel(t.id)">cancel</button>
              }
            </li>
          }
        </ul>
      }
    </div>
    <button type="button" data-testid="undo" [disabled]="stack().length === 0" (click)="undo()">
      Undo ({{ stack().length }})
    </button>
    <div data-testid="saving">{{ saving() ? 'saving' : '' }}</div>
    <div data-testid="message">{{ message() }}</div>
    <div data-testid="count">{{ doneCount() }} of {{ rows().length }} done</div>
  `,
})
export class App {
  private readonly base = signal<Task[]>([]);
  private readonly ops = signal<Op[]>([]);
  protected readonly stack = signal<Op[]>([]);
  protected readonly status = signal<'loading' | 'error' | 'ok'>('loading');
  protected readonly loadError = signal('');
  protected readonly message = signal('');
  protected readonly editing = signal<Record<number, string>>({});

  private seq = 0;
  private fetchCounter = 0;
  private applied = 0;

  protected readonly rows = computed(() => project(this.base(), this.ops()));
  protected readonly doneCount = computed(() => this.rows().filter((t) => t.done).length);
  protected readonly saving = computed(() => this.ops().some((o) => o.state === 'air'));

  constructor() {
    this.load();
  }

  protected load(): void {
    this.status.set('loading');
    const s = ++this.fetchCounter;
    fetchTasks().then(
      (list) => {
        if (s < this.applied) return;
        this.apply(s, list);
        this.status.set('ok');
      },
      (e: unknown) => {
        if (this.status() !== 'ok') {
          if (s >= this.applied) {
            this.loadError.set(this.msg(e));
            this.status.set('error');
          }
        }
      },
    );
  }

  private apply(s: number, list: Task[]): void {
    this.applied = s;
    this.base.set(list);
    this.ops.update((ops) => ops.filter((o) => !(o.state === 'accepted' && o.fetchSeq <= s)));
  }

  private msg(e: unknown): string {
    return e instanceof Error ? e.message : String(e);
  }

  private view(id: number, ops = this.ops()): Task | undefined {
    return project(this.base(), ops).find((t) => t.id === id);
  }

  protected toggle(t: Task): void {
    this.change('done', t, { done: !t.done }, true);
  }

  protected remove(t: Task): void {
    this.change('delete', t, {}, true);
  }

  protected edit(t: Task): void {
    this.editing.update((e) => ({ ...e, [t.id]: t.title }));
  }

  protected typed(id: number, ev: Event): void {
    const v = (ev.target as HTMLInputElement).value;
    this.editing.update((e) => ({ ...e, [id]: v }));
  }

  protected cancel(id: number): void {
    this.editing.update((e) => {
      const { [id]: _, ...rest } = e;
      return rest;
    });
  }

  protected save(t: Task): void {
    const text = (this.editing()[t.id] ?? '').trim();
    this.cancel(t.id);
    const cur = this.view(t.id);
    if (!cur || text === '' || text === cur.title) return;
    this.change('rename', cur, { title: text }, true);
  }

  private change(
    kind: Op['kind'],
    t: Task,
    v: { title?: string; done?: boolean },
    inStack: boolean,
    undoes: Op | null = null,
  ): void {
    this.message.set('');
    const op: Op = {
      seq: ++this.seq,
      kind,
      id: t.id,
      title: v.title ?? t.title,
      done: v.done ?? t.done,
      snapshot: { ...t },
      label: '',
      state: 'air',
      fetchSeq: 0,
      undoes,
    };
    const q = `"${t.title}"`;
    op.label =
      kind === 'rename'
        ? `could not rename ${q}`
        : kind === 'done'
          ? `could not mark ${q} ${op.done ? 'done' : 'not done'}`
          : kind === 'delete'
            ? `could not delete ${q}`
            : `could not restore ${q}`;
    this.ops.update((o) => [...o, op]);
    if (inStack) this.stack.update((s) => [...s, op].slice(-5));
    this.send(op);
  }

  private send(op: Op): void {
    const p =
      op.kind === 'rename'
        ? renameTask(op.id, op.title)
        : op.kind === 'done'
          ? setDone(op.id, op.done)
          : op.kind === 'delete'
            ? deleteTask(op.id)
            : restoreTask(op.id);
    p.then(
      () => {
        op.fetchSeq = ++this.fetchCounter;
        this.ops.update((o) => o.map((x) => (x === op ? { ...op, state: 'accepted' as const } : x)));
        this.reload(op);
      },
      (e: unknown) => {
        this.ops.update((o) => o.filter((x) => x.seq !== op.seq));
        this.stack.update((s) => s.filter((x) => x !== op));
        if (op.undoes) {
          const u = op.undoes;
          this.stack.update((s) => [...s, u].sort((a, b) => a.seq - b.seq).slice(-5));
        }
        this.message.set(`${op.label}: ${this.msg(e)}`);
      },
    );
  }

  private reload(op: Op): void {
    const s = op.fetchSeq;
    fetchTasks().then(
      (list) => {
        if (s < this.applied) return;
        this.apply(s, list);
      },
      (e: unknown) => {
        if (s >= this.applied) this.message.set(`could not reload: ${this.msg(e)}`);
      },
    );
  }

  protected undo(): void {
    const s = this.stack();
    const c = s[s.length - 1];
    if (!c) return;
    this.stack.set(s.slice(0, -1));
    const without = this.ops().filter((o) => o !== c && o.seq !== c.seq);
    const live = this.ops().some((o) => o.seq === c.seq);
    const prev = (live ? this.view(c.id, without) : undefined) ?? c.snapshot;
    // ops stored are replaced by copies on accept; match by seq
    if (c.kind === 'delete') {
      this.change('restore', { ...prev, ...c.snapshot }, {}, false, c);
    } else if (c.kind === 'rename') {
      const cur = this.view(c.id) ?? prev;
      this.change('rename', cur, { title: prev.title }, false, c);
    } else {
      const cur = this.view(c.id) ?? prev;
      this.change('done', cur, { done: prev.done }, false, c);
    }
  }
}
