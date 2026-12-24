import { Component, input, output } from '@angular/core';
import type { Ticket } from '../api.js';

@Component({
  selector: 'app-ticket-list',
  template: `
    <ul>
      @for (ticket of tickets(); track ticket.id) {
        <li>
          <button type="button" data-testid="ticket" id="ticket-{{ ticket.id }}" (click)="opened.emit(ticket.id)">
            {{ label(ticket) }}
          </button>
          <button
            type="button"
            data-testid="star"
            [attr.aria-describedby]="'ticket-' + ticket.id"
            (click)="starred.emit(ticket.id)"
          >
            {{ ticket.starred ? 'unstar' : 'star' }}
          </button>
        </li>
      }
    </ul>
  `,
})
export class TicketList {
  readonly tickets = input.required<readonly Ticket[]>();
  readonly opened = output<number>();
  readonly starred = output<number>();

  protected label(ticket: Ticket): string {
    const marks = [ticket.unread ? 'unread' : '', ticket.starred ? 'starred' : ''].filter(Boolean);
    return marks.length ? `${ticket.subject} (${marks.join(', ')})` : ticket.subject;
  }
}
