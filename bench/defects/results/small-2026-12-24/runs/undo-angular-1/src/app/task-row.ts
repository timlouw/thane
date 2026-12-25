import { Component, computed, inject, input } from '@angular/core';
import type { Task } from '../api.js';
import { TasksStore } from './tasks.store';

@Component({
  selector: 'app-task-row',
  host: { class: 'task-row' },
  template: `
    <span data-testid="task">{{ label() }}</span>
    <input
      type="checkbox"
      data-testid="done"
      [checked]="task().done"
      [attr.aria-label]="'Done: ' + task().title"
      (change)="store.toggle(task().id)"
    />
    <button type="button" data-testid="edit" (click)="store.startEdit(task().id)">edit</button>
    <button type="button" data-testid="delete" (click)="store.remove(task().id)">delete</button>
    @if (editing()) {
      <div class="editor">
        <input
          data-testid="title-input"
          aria-label="Task title"
          [value]="draft()"
          (input)="onInput($event)"
          (keydown.enter)="store.save(task().id)"
          (keydown.escape)="store.cancel(task().id)"
        />
        <button type="button" data-testid="save" (click)="store.save(task().id)">save</button>
        <button type="button" data-testid="cancel" (click)="store.cancel(task().id)">cancel</button>
      </div>
    }
  `,
})
export class TaskRow {
  readonly task = input.required<Task>();
  protected readonly store = inject(TasksStore);

  protected readonly label = computed(() => (this.task().done ? `${this.task().title} (done)` : this.task().title));
  protected readonly editing = computed(() => this.store.editors().has(this.task().id));
  protected readonly draft = computed(() => this.store.editors().get(this.task().id) ?? '');

  protected onInput(event: Event): void {
    this.store.setDraft(this.task().id, (event.target as HTMLInputElement).value);
  }
}
