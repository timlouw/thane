import { Component, computed, inject, signal } from '@angular/core';
import { DeskStore } from './store';
import { TicketList } from './ticket-list';
import { TicketView } from './ticket-view';

type Tab = 'inbox' | 'starred';

@Component({
  selector: 'app-root',
  imports: [TicketList, TicketView],
  template: `
    <header>
      <h1>Support desk</h1>
      <p data-testid="unread-count">{{ unreadCount() }} unread</p>
      <p data-testid="starred-count">{{ starredTickets().length }} starred</p>
      <nav aria-label="Views">
        <button type="button" data-testid="tab-inbox" [attr.aria-current]="!store.session() && tab() === 'inbox' ? 'page' : null" (click)="show('inbox')">Inbox</button>
        <button type="button" data-testid="tab-starred" [attr.aria-current]="!store.session() && tab() === 'starred' ? 'page' : null" (click)="show('starred')">Starred</button>
        <button type="button" data-testid="refresh" (click)="store.refresh()">Refresh</button>
      </nav>
      <p data-testid="notice" role="status">{{ store.notice() }}</p>
    </header>
    <main>
      @if (store.session()) {
        <section data-testid="ticket-view" aria-label="Ticket">
          <app-ticket-view />
        </section>
      } @else if (tab() === 'inbox') {
        <section data-testid="inbox" aria-label="Inbox">
          <label>
            Filter
            <input type="text" data-testid="filter" [value]="filter()" (input)="setFilter($event)" />
          </label>
          @if (store.tickets() === null) {
            @if (store.loadError() !== null) {
              <p>tickets error: {{ store.loadError() }}</p>
              <button type="button" data-testid="retry-tickets" (click)="store.retry()">Retry</button>
            } @else {
              <p>loading tickets</p>
            }
          } @else if (inboxTickets().length) {
            <app-ticket-list
              [tickets]="inboxTickets()"
              (opened)="store.open($event)"
              (starred)="store.toggleStar($event)"
            />
          } @else {
            <p>no tickets</p>
          }
        </section>
      } @else {
        <section data-testid="starred" aria-label="Starred">
          @if (store.tickets() === null) {
            @if (store.loadError() !== null) {
              <p>tickets error: {{ store.loadError() }}</p>
              <button type="button" data-testid="retry-tickets" (click)="store.retry()">Retry</button>
            } @else {
              <p>loading tickets</p>
            }
          } @else if (starredTickets().length) {
            <app-ticket-list
              [tickets]="starredTickets()"
              (opened)="store.open($event)"
              (starred)="store.toggleStar($event)"
            />
          } @else {
            <p>no starred tickets</p>
          }
        </section>
      }
    </main>
  `,
})
export class App {
  protected readonly store = inject(DeskStore);
  protected readonly tab = signal<Tab>('inbox');
  protected readonly filter = signal('');

  protected readonly unreadCount = computed(
    () => this.store.tickets()?.filter((t) => t.unread).length ?? 0,
  );
  protected readonly starredTickets = computed(
    () => this.store.tickets()?.filter((t) => t.starred) ?? [],
  );
  protected readonly inboxTickets = computed(() => {
    const text = this.filter().toLowerCase();
    return this.store.tickets()?.filter((t) => t.subject.toLowerCase().includes(text)) ?? [];
  });

  protected show(tab: Tab): void {
    this.store.leave();
    this.tab.set(tab);
  }

  protected setFilter(event: Event): void {
    this.filter.set((event.target as HTMLInputElement).value);
  }
}
