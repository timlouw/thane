// The reference task list in Angular 22: the tasks, their changes and the undo history in a service (tasks.ts),
// and a row component a task, tracked by id, that holds its editor. No resource() or other optimistic mechanism of
// Angular's fits: a change is laid over the server's list in a signal of its own, and taken back on its own.
import { Component, computed, inject } from '@angular/core';
import { TaskRow } from './task-row';
import { TaskList } from './tasks';

@Component({
  selector: 'app-root',
  imports: [TaskRow],
  template: `
    <p data-testid="saving">{{ list.saving() ? 'saving' : '' }}</p>
    <p data-testid="message">{{ list.message() }}</p>
    <button data-testid="undo" [disabled]="list.history().length === 0" (click)="list.undo()">
      Undo ({{ list.history().length }})
    </button>
    <section data-testid="tasks">
      @switch (list.first()) {
        @case ('loading') {
          <p>loading tasks</p>
        }
        @case ('failed') {
          <p>
            tasks error: {{ list.firstMessage() }}
            <button data-testid="retry" (click)="list.retry()">retry</button>
          </p>
        }
        @default {
          @if (list.tasks().length === 0) {
            <p>no tasks</p>
          } @else {
            <ul>
              @for (task of list.tasks(); track task.id) {
                <li>
                  <app-task-row
                    [task]="task"
                    (toggled)="list.toggle(task)"
                    (deleted)="list.remove(task)"
                    (renamed)="list.rename(task, $event)"
                  />
                </li>
              }
            </ul>
          }
        }
      }
    </section>
    <p data-testid="count">{{ done() }} of {{ list.tasks().length }} done</p>
  `,
})
export class App {
  protected readonly list = inject(TaskList);
  protected readonly done = computed(() => this.list.tasks().filter((task) => task.done).length);
}
