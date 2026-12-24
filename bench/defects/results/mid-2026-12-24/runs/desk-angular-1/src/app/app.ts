import { Component, computed, inject } from '@angular/core';
import type { Ticket } from '../api.js';
import { Desk } from './desk';
import { TicketList } from './ticket-list';
import { TicketView } from './ticket-view';

@Component({
  selector: 'app-root',
  imports: [TicketList, TicketView],
  template: `
    <header>
      <h1>Support desk</h1>
      <p data-testid="unread-count">{{ unread() }} unread</p>
      <p data-testid="starred-count">{{ starred() }} starred</p>
      <nav aria-label="Views">
        <button
          type="button"
          data-testid="tab-inbox"
          [attr.aria-current]="desk.view() === 'inbox' ? 'page' : null"
          (click)="desk.show('inbox')"
        >Inbox</button>
        <button
          type="button"
          data-testid="tab-starred"
          [attr.aria-current]="desk.view() === 'starred' ? 'page' : null"
          (click)="desk.show('starred')"
        >Starred</button>
      </nav>
      <button type="button" data-testid="refresh" (click)="desk.refresh()">refresh</button>
      <p data-testid="notice" role="status">{{ desk.notice() }}</p>
    </header>
    <main>
      @switch (desk.view()) {
        @case ('inbox') {
          <section data-testid="inbox" aria-label="Inbox">
            <label>
              Filter
              <input type="text" data-testid="filter" [value]="desk.filter()" (input)="onFilter($event)" />
            </label>
            <app-ticket-list [shows]="matches()" empty="no tickets" />
          </section>
        }
        @case ('starred') {
          <section data-testid="starred" aria-label="Starred tickets">
            <app-ticket-list [shows]="isStarred" empty="no starred tickets" />
          </section>
        }
        @case ('ticket') {
          <app-ticket-view data-testid="ticket-view" />
        }
      }
    </main>
  `,
})
export class App {
  protected readonly desk = inject(Desk);

  protected readonly unread = computed(
    () => this.desk.tickets()?.filter((ticket) => ticket.unread).length ?? 0,
  );
  protected readonly starred = computed(
    () => this.desk.tickets()?.filter((ticket) => ticket.starred).length ?? 0,
  );

  protected readonly matches = computed(() => {
    const filter = this.desk.filter().toLowerCase();
    return (ticket: Ticket) => ticket.subject.toLowerCase().includes(filter);
  });
  protected readonly isStarred = (ticket: Ticket) => ticket.starred;

  protected onFilter(event: Event): void {
    this.desk.filter.set((event.target as HTMLInputElement).value);
  }
}
