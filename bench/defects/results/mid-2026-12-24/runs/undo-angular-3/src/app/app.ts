import { Component, ElementRef, Injector, afterNextRender, inject, signal } from '@angular/core';
import type { Task } from '../api.js';
import { TaskStore } from './task-store';

@Component({
  selector: 'app-root',
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  protected readonly store = inject(TaskStore);
  /** what is typed in each open editor, by task id */
  protected readonly drafts = signal<ReadonlyMap<number, string>>(new Map());
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  protected edit(task: Task): void {
    if (!this.drafts().has(task.id)) this.type(task.id, task.title);
    this.focus(`#title-${task.id}`);
  }

  protected type(id: number, value: string): void {
    this.drafts.update((drafts) => new Map(drafts).set(id, value));
  }

  protected save(id: number): void {
    const draft = this.drafts().get(id);
    if (draft === undefined) return;
    this.close(id);
    this.store.rename(id, draft);
  }

  protected close(id: number): void {
    this.drafts.update((drafts) => {
      const next = new Map(drafts);
      next.delete(id);
      return next;
    });
    this.focus(`#edit-${id}`);
  }

  private focus(selector: string): void {
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(), {
      injector: this.injector,
    });
  }
}
