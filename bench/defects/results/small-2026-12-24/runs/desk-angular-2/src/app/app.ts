import { Component, inject } from '@angular/core';
import type { Ticket } from '../api.js';
import { DeskStore } from './desk-store';

@Component({
  selector: 'app-root',
  template: `
    <header>
      <p>
        <span data-testid="unread-count">{{ store.unreadCount() }} unread</span>
        <span data-testid="starred-count">{{ store.starredCount() }} starred</span>
      </p>
      <nav>
        <button type="button" data-testid="tab-inbox" (click)="store.show('inbox')">Inbox</button>
        <button type="button" data-testid="tab-starred" (click)="store.show('starred')">Starred</button>
        <button type="button" data-testid="refresh" (click)="store.refresh()">Refresh</button>
      </nav>
      <p data-testid="notice" role="alert">{{ store.notice() }}</p>
    </header>

    <main>
      @switch (store.view()) {
        @case ('inbox') {
          <section data-testid="inbox" aria-label="Inbox">
            <label>
              Filter
              <input
                type="text"
                data-testid="filter"
                [value]="store.filter()"
                (input)="store.filter.set(textOf($event))"
              />
            </label>
            @if (store.loaded()) {
              @if (store.inboxRows().length === 0) {
                <p>no tickets</p>
              }
              <ul>
                @for (t of store.inboxRows(); track t.id) {
                  <li>
                    <button type="button" data-testid="ticket" (click)="store.open(t.id)">{{ t.subject }}{{ marks(t) }}</button>
                    <button type="button" data-testid="star" (click)="store.toggleStar(t.id)">{{ t.starred ? 'unstar' : 'star' }}</button>
                  </li>
                }
              </ul>
            } @else if (store.ticketsError(); as error) {
              <p>tickets error: {{ error }}</p>
              <button type="button" data-testid="retry-tickets" (click)="store.retryTickets()">Retry</button>
            } @else {
              <p>loading tickets</p>
            }
          </section>
        }
        @case ('starred') {
          <section data-testid="starred" aria-label="Starred tickets">
            @if (store.loaded()) {
              @if (store.starredRows().length === 0) {
                <p>no starred tickets</p>
              }
              <ul>
                @for (t of store.starredRows(); track t.id) {
                  <li>
                    <button type="button" data-testid="ticket" (click)="store.open(t.id)">{{ t.subject }}{{ marks(t) }}</button>
                    <button type="button" data-testid="star" (click)="store.toggleStar(t.id)">{{ t.starred ? 'unstar' : 'star' }}</button>
                  </li>
                }
              </ul>
            } @else if (store.ticketsError(); as error) {
              <p>tickets error: {{ error }}</p>
              <button type="button" data-testid="retry-tickets" (click)="store.retryTickets()">Retry</button>
            } @else {
              <p>loading tickets</p>
            }
          </section>
        }
        @case ('ticket') {
          <section data-testid="ticket-view" aria-label="Ticket">
            @if (store.openTicket(); as t) {
              <h2 data-testid="subject">{{ t.subject }}</h2>
              <button type="button" data-testid="star" (click)="store.toggleStar(t.id)">{{ t.starred ? 'unstar' : 'star' }}</button>
            }
            <section data-testid="messages" aria-label="Messages">
              @if (store.messagesError(); as error) {
                <p>messages error: {{ error }}</p>
                <button type="button" data-testid="retry-messages" (click)="store.retryMessages()">Retry</button>
              } @else if (store.messages() === null) {
                <p>loading messages</p>
              } @else {
                <ul>
                  @for (m of store.shownMessages(); track $index) {
                    <li data-testid="message">{{ m.author }}: {{ m.text }}</li>
                  }
                </ul>
              }
            </section>
            @if (store.nextId() !== null) {
              <button type="button" data-testid="next" (click)="store.openNext()">Next</button>
            }
          </section>
        }
      }
    </main>
  `,
})
export class App {
  protected readonly store = inject(DeskStore);

  protected textOf(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected marks(t: Ticket): string {
    const parts = [t.unread ? 'unread' : '', t.starred ? 'starred' : ''].filter((part) => part !== '');
    return parts.length > 0 ? ` (${parts.join(', ')})` : '';
  }
}
