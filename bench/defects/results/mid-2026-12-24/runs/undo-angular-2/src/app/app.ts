import { Component, ElementRef, Injector, afterNextRender, inject, signal } from '@angular/core';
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
  /** what each open editor holds, by task id; only save and cancel close one */
  protected readonly drafts = signal<ReadonlyMap<number, string>>(new Map());

  protected edit(id: number, title: string): void {
    if (!this.drafts().has(id)) this.type(id, title);
    this.focus(`#title-${id}`);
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

  protected remove(id: number): void {
    this.store.remove(id);
    this.focus('#undo');
  }

  protected undo(): void {
    this.store.undo();
    if (this.store.undoCount() === 0) this.focus('h1');
  }

  private focus(selector: string): void {
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(), {
      injector: this.injector,
    });
  }
}
