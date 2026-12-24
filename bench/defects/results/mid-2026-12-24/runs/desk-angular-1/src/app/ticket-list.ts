import { Component, computed, inject, input } from '@angular/core';
import type { Ticket } from '../api.js';
import { Desk } from './desk';

function label({ subject, unread, starred }: Ticket): string {
  const marks = [unread && 'unread', starred && 'starred'].filter(Boolean).join(', ');
  return marks ? `${subject} (${marks})` : subject;
}

@Component({
  selector: 'app-ticket-list',
  template: `
    @if (desk.tickets() === null) {
      @if (desk.loadError(); as error) {
        <p role="alert">tickets error: {{ error }}</p>
        <button type="button" data-testid="retry-tickets" (click)="desk.retryTickets()">retry</button>
      } @else {
        <p>loading tickets</p>
      }
    } @else {
      <ul>
        @for (row of rows(); track row.ticket.id) {
          <li>
            <button type="button" data-testid="ticket" (click)="desk.open(row.ticket.id)">{{ row.label }}</button>
            <button
              type="button"
              data-testid="star"
              [attr.aria-label]="(row.ticket.starred ? 'unstar ' : 'star ') + row.ticket.subject"
              (click)="desk.toggleStar(row.ticket)"
            >{{ row.ticket.starred ? 'unstar' : 'star' }}</button>
          </li>
        }
      </ul>
      @if (rows().length === 0) {
        <p>{{ empty() }}</p>
      }
    }
  `,
})
export class TicketList {
  protected readonly desk = inject(Desk);

  readonly shows = input.required<(ticket: Ticket) => boolean>();
  readonly empty = input.required<string>();

  protected readonly rows = computed(() =>
    (this.desk.tickets() ?? [])
      .filter(this.shows())
      .map((ticket) => ({ ticket, label: label(ticket) })),
  );
}
