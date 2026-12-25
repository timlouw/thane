import { Component, computed, signal } from '@angular/core';
import type { Task } from '../api.js';
import * as api from '../api.js';
import { TaskStore } from './task-store';

@Component({
  selector: 'app-root',
  template: `
    <main>
      <h1>Tasks</h1>

      <div data-testid="tasks">
        @if (store.base() === null) {
          @if (store.loadError(); as error) {
            <p>tasks error: {{ error }}</p>
            <button type="button" data-testid="retry" (click)="store.retry()">retry</button>
          } @else {
            <p>loading tasks</p>
          }
        } @else if (rows().length === 0) {
          <p>no tasks</p>
        } @else {
          <ul>
            @for (row of rows(); track row.task.id) {
              <li>
                <span data-testid="task">{{ row.label }}</span>
                @if (editing() === row.task.id) {
                  <input
                    data-testid="title-input"
                    aria-label="Task title"
                    [value]="draft()"
                    (input)="typed($event)"
                    (keydown.enter)="save()"
                    (keydown.escape)="cancel()"
                  />
                  <button type="button" data-testid="save" (click)="save()">save</button>
                  <button type="button" data-testid="cancel" (click)="cancel()">cancel</button>
                }
                <input
                  type="checkbox"
                  data-testid="done"
                  [checked]="row.task.done"
                  [attr.aria-label]="'Done: ' + row.task.title"
                  (change)="mark(row.task, $event)"
                />
                <button type="button" data-testid="edit" (click)="edit(row.task)">edit</button>
                <button type="button" data-testid="delete" (click)="remove(row.task)">delete</button>
              </li>
            }
          </ul>
        }
      </div>

      <p>
        <button type="button" data-testid="undo" [disabled]="store.undoCount() === 0" (click)="store.undo()">
          Undo ({{ store.undoCount() }})
        </button>
      </p>
      <p data-testid="count">{{ count() }}</p>
      <p data-testid="saving" role="status">{{ store.inAir() > 0 ? 'saving' : '' }}</p>
      <p data-testid="message" role="alert">{{ store.message() }}</p>
    </main>
  `,
})
export class App {
  protected readonly store = new TaskStore(api);
  /** the task whose row holds the open editor */
  protected readonly editing = signal<number | null>(null);
  /** what the editor's input holds: only the user changes it */
  protected readonly draft = signal('');

  protected readonly rows = computed(() =>
    this.store.rows().map((task) => ({ task, label: task.done ? `${task.title} (done)` : task.title })),
  );
  protected readonly count = computed(() => {
    const rows = this.rows();
    return `${rows.filter((row) => row.task.done).length} of ${rows.length} done`;
  });

  protected mark(task: Task, event: Event): void {
    this.store.mark(task, (event.target as HTMLInputElement).checked);
  }

  protected remove(task: Task): void {
    if (this.editing() === task.id) this.editing.set(null);
    this.store.remove(task);
  }

  protected edit(task: Task): void {
    this.draft.set(task.title);
    this.editing.set(task.id);
  }

  protected typed(event: Event): void {
    this.draft.set((event.target as HTMLInputElement).value);
  }

  protected save(): void {
    const id = this.editing();
    this.editing.set(null);
    const task = this.store.rows().find((one) => one.id === id);
    if (task) this.store.rename(task, this.draft().trim());
  }

  protected cancel(): void {
    this.editing.set(null);
  }
}
