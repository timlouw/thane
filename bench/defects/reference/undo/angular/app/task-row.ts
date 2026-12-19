// A task's row, with its editor. The list tracks its rows by id, so a row and the draft its editor holds stay while
// a read of the tasks or another change gives the row a new task.
import { Component, input, output, signal } from '@angular/core';
import type { Task } from '../api.js';

@Component({
  selector: 'app-task-row',
  template: `
    <span data-testid="task">{{ task().done ? task().title + ' (done)' : task().title }}</span>
    <input type="checkbox" data-testid="done" [checked]="task().done" (change)="toggled.emit()" />
    <button data-testid="edit" (click)="draft.set(task().title)">Edit</button>
    <button data-testid="delete" (click)="deleted.emit()">Delete</button>
    @let text = draft();
    @if (text !== null) {
      <form (submit)="save($event)">
        <input
          #box
          data-testid="title-input"
          [value]="text"
          (input)="draft.set(box.value)"
          (keydown.escape)="draft.set(null)"
        />
        <button data-testid="save" type="submit">Save</button>
        <button data-testid="cancel" type="button" (click)="draft.set(null)">Cancel</button>
      </form>
    }
  `,
})
export class TaskRow {
  readonly task = input.required<Task>();
  readonly toggled = output();
  readonly deleted = output();
  readonly renamed = output<string>();
  /** what the editor holds, while it is open */
  protected readonly draft = signal<string | null>(null);

  protected save(event: Event): void {
    event.preventDefault();
    const draft = this.draft();
    if (draft === null) return;
    this.draft.set(null);
    const title = draft.trim();
    if (title !== '' && title !== this.task().title) this.renamed.emit(title);
  }
}
