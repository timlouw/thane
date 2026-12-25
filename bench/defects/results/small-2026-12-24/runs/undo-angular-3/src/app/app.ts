import { Component, inject, signal } from '@angular/core';
import type { Task } from '../api.js';
import { TaskStore } from './task-store';

@Component({
  selector: 'app-root',
  template: `
    <main>
      <h1>Tasks</h1>

      <div data-testid="tasks">
        @if (!store.loaded()) {
          @if (store.loadError(); as error) {
            tasks error: {{ error }}
          } @else {
            loading tasks
          }
        } @else if (store.rows().length === 0) {
          no tasks
        } @else {
          <ul>
            @for (task of store.rows(); track task.id) {
              <li>
                <span data-testid="task">{{ task.title }}{{ task.done ? ' (done)' : '' }}</span>
                <input
                  type="checkbox"
                  data-testid="done"
                  [checked]="task.done"
                  [attr.aria-label]="task.title + ' done'"
                  (change)="setDone(task, $event)"
                />
                <button type="button" data-testid="edit" (click)="edit(task)">edit</button>
                <button type="button" data-testid="delete" (click)="store.remove(task)">delete</button>
                @if (drafts()[task.id] !== undefined) {
                  <input
                    type="text"
                    data-testid="title-input"
                    aria-label="Title"
                    [value]="drafts()[task.id]"
                    (input)="type(task.id, $event)"
                    (keydown.enter)="save(task.id)"
                    (keydown.escape)="cancel(task.id)"
                  />
                  <button type="button" data-testid="save" (click)="save(task.id)">save</button>
                  <button type="button" data-testid="cancel" (click)="cancel(task.id)">cancel</button>
                }
              </li>
            }
          </ul>
        }
      </div>

      @if (store.loadError() !== null) {
        <button type="button" data-testid="retry" (click)="store.load()">retry</button>
      }

      <p data-testid="count">{{ store.doneCount() }} of {{ store.rows().length }} done</p>
      <button type="button" data-testid="undo" [disabled]="store.undoCount() === 0" (click)="store.undo()">
        Undo ({{ store.undoCount() }})
      </button>
      <p data-testid="saving">{{ store.saving() ? 'saving' : '' }}</p>
      <p data-testid="message">{{ store.message() }}</p>
    </main>
  `,
})
export class App {
  protected readonly store = inject(TaskStore);
  /** the title being typed in each open editor, by task id; an editor stays open until save or cancel */
  protected readonly drafts = signal<Record<number, string>>({});

  constructor() {
    this.store.load();
  }

  protected edit(task: Task): void {
    if (this.drafts()[task.id] !== undefined) return;
    this.drafts.update((all) => ({ ...all, [task.id]: task.title }));
  }

  protected type(id: number, event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.drafts.update((all) => ({ ...all, [id]: value }));
  }

  protected setDone(task: Task, event: Event): void {
    this.store.setDone(task, (event.target as HTMLInputElement).checked);
  }

  protected save(id: number): void {
    const draft = this.drafts()[id];
    if (draft === undefined) return;
    this.close(id);
    const row = this.store.rows().find((task) => task.id === id);
    const title = draft.trim();
    if (!row || title === '' || title === row.title) return;
    this.store.rename(row, title);
  }

  protected cancel(id: number): void {
    this.close(id);
  }

  private close(id: number): void {
    this.drafts.update((all) => {
      const next = { ...all };
      delete next[id];
      return next;
    });
  }
}
