// The reference support desk in Angular 22: the tickets in a service (desk.ts) that every view reads, and the
// view and the filter in the app, which outlives every view, so the filter keeps its text while another view shows.
// A star and a read mark are saves: each shows at once over what the server said, and the tickets are read again
// when the server accepts it.
import { Component, computed, inject, signal } from '@angular/core';
import type { Ticket } from '../api.js';
import { Desk } from './desk';
import { TicketRows } from './ticket-rows';
import { TicketView } from './ticket-view';

type View = { name: 'inbox' } | { name: 'starred' } | { name: 'ticket'; id: number };

@Component({
  selector: 'app-root',
  imports: [TicketRows, TicketView],
  template: `
    <header>
      <p>
        <span data-testid="unread-count">{{ unread() }} unread</span>
        <span data-testid="starred-count">{{ starred().length }} starred</span>
      </p>
      <nav>
        <button data-testid="tab-inbox" (click)="view.set({ name: 'inbox' })">Inbox</button>
        <button data-testid="tab-starred" (click)="view.set({ name: 'starred' })">Starred</button>
        <button data-testid="refresh" (click)="desk.refresh()">Refresh</button>
      </nav>
      <p data-testid="notice">{{ desk.notice() }}</p>
    </header>
    @let shown = view();
    @switch (shown.name) {
      @case ('inbox') {
        <section data-testid="inbox">
          <input #box data-testid="filter" [value]="filter()" (input)="filter.set(box.value)" />
          <app-ticket-rows [tickets]="matching()" empty="no tickets" (opened)="open($event)" />
        </section>
      }
      @case ('starred') {
        <section data-testid="starred">
          <app-ticket-rows [tickets]="starred()" empty="no starred tickets" (opened)="open($event)" />
        </section>
      }
      @case ('ticket') {
        <section data-testid="ticket-view">
          @if (current(); as at) {
            <app-ticket-view [ticket]="at.ticket" [next]="at.next" (opened)="open($event)" />
          } @else {
            <p>no such ticket</p>
          }
        </section>
      }
    }
  `,
})
export class App {
  protected readonly desk = inject(Desk);
  protected readonly view = signal<View>({ name: 'inbox' });
  protected readonly filter = signal('');

  protected readonly unread = computed(() => this.desk.tickets().filter((ticket) => ticket.unread).length);
  protected readonly starred = computed(() => this.desk.tickets().filter((ticket) => ticket.starred));
  protected readonly matching = computed(() => {
    const filter = this.filter().toLowerCase();
    return this.desk.tickets().filter((ticket) => ticket.subject.toLowerCase().includes(filter));
  });
  /** The ticket the view shows, and the one after it in the server's answer */
  protected readonly current = computed(() => {
    const view = this.view();
    if (view.name !== 'ticket') return undefined;
    const tickets = this.desk.tickets();
    const at = tickets.findIndex((ticket) => ticket.id === view.id);
    return at === -1 ? undefined : { ticket: tickets[at], next: tickets[at + 1] };
  });

  protected open(ticket: Ticket): void {
    this.view.set({ name: 'ticket', id: ticket.id });
    this.desk.opened(ticket);
  }
}
