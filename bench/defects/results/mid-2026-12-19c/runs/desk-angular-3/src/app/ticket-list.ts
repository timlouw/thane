import { Component, inject, input } from '@angular/core';
import { Desk } from './desk';

@Component({
  selector: 'app-ticket-list',
  template: `
    @if (desk.status() === 'loading') {
      <p>loading tickets</p>
    } @else if (desk.status() === 'error') {
      <p>tickets error: {{ desk.error() }}</p>
      <button type="button" data-testid="retry-tickets" (click)="desk.retry()">retry</button>
    } @else if (rows().length === 0) {
      <p>{{ empty() }}</p>
    } @else {
      <ul>
        @for (t of rows(); track t.id) {
          <li>
            <button type="button" data-testid="ticket" (click)="desk.open(t.id)">{{ t.subject }}{{ t.unread ? (t.starred ? ' (unread, starred)' : ' (unread)') : t.starred ? ' (starred)' : '' }}</button>
            <button type="button" data-testid="star" (click)="desk.toggleStar(t.id)">{{ t.starred ? 'unstar' : 'star' }}</button>
          </li>
        }
      </ul>
    }
  `,
})
export class TicketList {
  protected readonly desk = inject(Desk);
  readonly rows = input.required<{ id: number; subject: string; unread: boolean; starred: boolean }[]>();
  readonly empty = input.required<string>();
}
