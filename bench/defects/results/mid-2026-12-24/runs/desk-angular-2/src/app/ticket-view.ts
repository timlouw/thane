import { afterRenderEffect, Component, computed, ElementRef, inject, viewChild } from '@angular/core';
import { DeskStore } from './store';

@Component({
  selector: 'app-ticket-view',
  template: `
    @if (session(); as session) {
      <div>
        <h2 #heading tabindex="-1" data-testid="subject">{{ ticket()?.subject }}</h2>
        @if (ticket(); as ticket) {
          <button type="button" data-testid="star" (click)="store.toggleStar(ticket.id)">{{
            ticket.starred ? 'unstar' : 'star'
          }}</button>
        }
      </div>
      <div data-testid="messages" aria-live="polite">
        @if (session.messages(); as messages) {
          <ul>
            @for (message of messages; track $index) {
              <li data-testid="message">{{ message.author }}: {{ message.text }}</li>
            }
            @for (reply of session.replies(); track $index) {
              <li data-testid="message">{{ reply.author }}: {{ reply.text }}</li>
            }
          </ul>
        } @else if (session.error() !== null) {
          <p>messages error: {{ session.error() }}</p>
          <button type="button" data-testid="retry-messages" (click)="session.load()">Retry</button>
        } @else {
          <p>loading messages</p>
        }
      </div>
      @if (nextId(); as next) {
        <button type="button" data-testid="next" (click)="store.open(next.id)">Next</button>
      }
    }
  `,
})
export class TicketView {
  protected readonly store = inject(DeskStore);
  protected readonly session = this.store.session;
  protected readonly ticket = computed(() =>
    this.store.tickets()?.find((t) => t.id === this.session()?.id),
  );
  protected readonly nextId = computed(() => {
    const tickets = this.store.tickets() ?? [];
    const index = tickets.findIndex((t) => t.id === this.session()?.id);
    const next = index < 0 ? undefined : tickets[index + 1];
    // Wrapped, so that a ticket with the id 0 still has its button.
    return next ? { id: next.id } : null;
  });
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');

  constructor() {
    // Focus follows the ticket that is opened, as the button that opened it is gone.
    afterRenderEffect(() => {
      this.session();
      this.heading()?.nativeElement.focus();
    });
  }
}
