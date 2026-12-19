// A list of tickets as the Inbox and the Starred view show it: the first load's state, then a row a ticket.
import { Component, inject, input, output } from '@angular/core';
import type { Ticket } from '../api.js';
import { Desk } from './desk';

@Component({
  selector: 'app-ticket-rows',
  template: `
    @switch (desk.first()) {
      @case ('loading') {
        <p>loading tickets</p>
      }
      @case ('failed') {
        <p>
          tickets error: {{ desk.firstMessage() }}
          <button data-testid="retry-tickets" (click)="desk.retry()">retry</button>
        </p>
      }
      @default {
        @if (tickets().length === 0) {
          <p>{{ empty() }}</p>
        } @else {
          <ul>
            @for (ticket of tickets(); track ticket.id) {
              <li>
                <span data-testid="ticket" (click)="opened.emit(ticket)">{{ label(ticket) }}</span>
                <button data-testid="star" (click)="desk.star(ticket)">{{ ticket.starred ? 'unstar' : 'star' }}</button>
              </li>
            }
          </ul>
        }
      }
    }
  `,
})
export class TicketRows {
  protected readonly desk = inject(Desk);
  readonly tickets = input.required<Ticket[]>();
  readonly empty = input.required<string>();
  readonly opened = output<Ticket>();

  protected label(ticket: Ticket): string {
    const marks = [ticket.unread ? 'unread' : '', ticket.starred ? 'starred' : ''].filter(Boolean);
    return marks.length === 0 ? ticket.subject : `${ticket.subject} (${marks.join(', ')})`;
  }
}
