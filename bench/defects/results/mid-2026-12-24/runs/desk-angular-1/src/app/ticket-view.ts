import { Component, computed, effect, ElementRef, inject, viewChild } from '@angular/core';
import { Desk } from './desk';

@Component({
  selector: 'app-ticket-view',
  template: `
    @if (ticket(); as ticket) {
      <h2 #heading tabindex="-1" data-testid="subject">{{ ticket.subject }}</h2>
      <button
        type="button"
        data-testid="star"
        [attr.aria-label]="(ticket.starred ? 'unstar ' : 'star ') + ticket.subject"
        (click)="desk.toggleStar(ticket)"
      >{{ ticket.starred ? 'unstar' : 'star' }}</button>
    }
    @if (nextId() !== null) {
      <button type="button" data-testid="next" (click)="next()">next</button>
    }
    @if (desk.session(); as session) {
      <div data-testid="messages" aria-live="polite">
        @if (session.error !== null) {
          <p role="alert">messages error: {{ session.error }}</p>
          <button type="button" data-testid="retry-messages" (click)="desk.retryMessages()">retry</button>
        } @else if (session.messages === null) {
          <p>loading messages</p>
        } @else {
          <ul>
            @for (message of session.messages; track $index) {
              <li data-testid="message">{{ message.author }}: {{ message.text }}</li>
            }
            @for (reply of session.replies; track $index) {
              <li data-testid="message">{{ reply.author }}: {{ reply.text }}</li>
            }
          </ul>
        }
      </div>
    }
  `,
})
export class TicketView {
  protected readonly desk = inject(Desk);
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');
  private readonly id = computed(() => this.desk.session()?.id);

  protected readonly ticket = computed(() =>
    this.desk.tickets()?.find((ticket) => ticket.id === this.id()),
  );

  protected readonly nextId = computed(() => {
    const tickets = this.desk.tickets() ?? [];
    const index = tickets.findIndex((ticket) => ticket.id === this.id());
    return index < 0 ? null : (tickets[index + 1]?.id ?? null);
  });

  constructor() {
    // The row that was clicked is gone, so focus moves to the ticket it opened.
    effect(() => {
      this.id();
      this.heading()?.nativeElement.focus();
    });
  }

  protected next(): void {
    const id = this.nextId();
    if (id !== null) this.desk.open(id);
  }
}
