import { afterNextRender, Component, ElementRef, inject, Injector, signal } from '@angular/core';
import type { Task } from '../api.js';
import { TaskStore } from './task-store';

@Component({
  selector: 'app-root',
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  protected readonly store = inject(TaskStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  /** what is typed in each open editor, by task id; kept while a row is away */
  protected readonly drafts = signal<ReadonlyMap<number, string>>(new Map());

  protected doneCount(): number {
    return this.store.rows().filter((task) => task.done).length;
  }

  protected edit(task: Task): void {
    if (!this.drafts().has(task.id)) this.type(task.id, task.title);
    this.focus(task.id, 'input[type=text]');
  }

  protected type(id: number, value: string): void {
    this.drafts.update((drafts) => new Map(drafts).set(id, value));
  }

  protected save(task: Task): void {
    const draft = this.drafts().get(task.id);
    if (draft === undefined) return;
    this.close(task.id);
    this.store.rename(task, draft.trim());
  }

  protected close(id: number): void {
    this.drafts.update((drafts) => {
      const next = new Map(drafts);
      next.delete(id);
      return next;
    });
    this.focus(id, '[data-testid=edit]');
  }

  private focus(id: number, selector: string): void {
    afterNextRender(
      () => this.host.nativeElement.querySelector<HTMLElement>(`#task-${id} ${selector}`)?.focus(),
      { injector: this.injector },
    );
  }
}
