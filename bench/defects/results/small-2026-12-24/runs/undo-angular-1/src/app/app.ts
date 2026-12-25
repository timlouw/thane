import { Component, inject } from '@angular/core';
import { TaskRow } from './task-row';
import { TasksStore } from './tasks.store';

@Component({
  selector: 'app-root',
  imports: [TaskRow],
  template: `
    <main>
      <h1>Tasks</h1>

      <div data-testid="tasks">
        @if (!store.loaded()) {
          <p>{{ store.loadError() === null ? 'loading tasks' : 'tasks error: ' + store.loadError() }}</p>
        } @else if (store.rows().length === 0) {
          <p>no tasks</p>
        } @else {
          <ul>
            @for (row of store.rows(); track row.id) {
              <li>
                <app-task-row [task]="row" />
              </li>
            }
          </ul>
        }
      </div>
      @if (store.loadError() !== null) {
        <button type="button" data-testid="retry" (click)="store.retry()">retry</button>
      }

      <div class="bar">
        <button type="button" data-testid="undo" [disabled]="store.stack().length === 0" (click)="store.undo()">
          Undo ({{ store.stack().length }})
        </button>
        <p data-testid="count">{{ store.doneCount() }} of {{ store.rows().length }} done</p>
      </div>
      <p data-testid="saving" role="status">{{ store.saving() ? 'saving' : '' }}</p>
      <p data-testid="message" role="alert">{{ store.message() }}</p>
    </main>
  `,
})
export class App {
  protected readonly store = inject(TasksStore);
}
