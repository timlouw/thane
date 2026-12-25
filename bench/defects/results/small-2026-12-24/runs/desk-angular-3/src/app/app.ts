import { Component, computed, inject, signal } from '@angular/core';
import type { Ticket } from '../api.js';
import { Desk } from './desk';

@Component({
  selector: 'app-root',
  template: `
    <header>
      <h1>Support desk</h1>
      <p data-testid="unread-count">{{ desk.unreadCount() }} unread</p>
      <p data-testid="starred-count">{{ desk.starredCount() }} starred</p>
      <nav>
        <button
          type="button"
          data-testid="tab-inbox"
          [attr.aria-current]="desk.view() === 'inbox' ? 'page' : null"
          (click)="desk.showInbox()"
        >
          Inbox
        </button>
        <button
          type="button"
          data-testid="tab-starred"
          [attr.aria-current]="desk.view() === 'starred' ? 'page' : null"
          (click)="desk.showStarred()"
        >
          Starred
        </button>
      </nav>
      <button type="button" data-testid="refresh" (click)="desk.refresh()">Refresh</button>
      <p data-testid="notice" role="status">{{ desk.notice() }}</p>
    </header>

    <main>
      @if (desk.view() === 'inbox') {
        <section data-testid="inbox" aria-label="Inbox">
          <label>
            Filter
            <input data-testid="filter" type="text" [value]="filter()" (input)="onFilter($event)" />
          </label>
          @if (desk.list() === null) {
            @if (desk.loadError(); as error) {
              <p>tickets error: {{ error }}</p>
              <button type="button" data-testid="retry-tickets" (click)="desk.retryTickets()">Retry</button>
            } @else {
              <p>loading tickets</p>
            }
          } @else {
            <ul>
              @for (ticket of inbox(); track ticket.id) {
                <li>
                  <button type="button" data-testid="ticket" (click)="desk.open(ticket.id)">{{ label(ticket) }}</button>
                  <button
                    type="button"
                    data-testid="star"
                    [attr.aria-label]="(ticket.starred ? 'unstar ' : 'star ') + ticket.subject"
                    (click)="desk.toggleStar(ticket.id)"
                  >{{ ticket.starred ? 'unstar' : 'star' }}</button>
                </li>
              }
            </ul>
            @if (inbox().length === 0) {
              <p>no tickets</p>
            }
          }
        </section>
      }

      @if (desk.view() === 'starred') {
        <section data-testid="starred" aria-label="Starred tickets">
          @if (desk.list() === null) {
            @if (desk.loadError(); as error) {
              <p>tickets error: {{ error }}</p>
              <button type="button" data-testid="retry-tickets" (click)="desk.retryTickets()">Retry</button>
            } @else {
              <p>loading tickets</p>
            }
          } @else {
            <ul>
              @for (ticket of desk.starredTickets(); track ticket.id) {
                <li>
                  <button type="button" data-testid="ticket" (click)="desk.open(ticket.id)">{{ label(ticket) }}</button>
                  <button
                    type="button"
                    data-testid="star"
                    [attr.aria-label]="(ticket.starred ? 'unstar ' : 'star ') + ticket.subject"
                    (click)="desk.toggleStar(ticket.id)"
                  >{{ ticket.starred ? 'unstar' : 'star' }}</button>
                </li>
              }
            </ul>
            @if (desk.starredTickets().length === 0) {
              <p>no starred tickets</p>
            }
          }
        </section>
      }

      @if (desk.view() === 'ticket') {
        <section data-testid="ticket-view" aria-label="Ticket">
          @if (desk.current(); as ticket) {
            <h2 data-testid="subject">{{ ticket.subject }}</h2>
            <button
              type="button"
              data-testid="star"
              [attr.aria-label]="(ticket.starred ? 'unstar ' : 'star ') + ticket.subject"
              (click)="desk.toggleStar(ticket.id)"
            >{{ ticket.starred ? 'unstar' : 'star' }}</button>
          }
          <div data-testid="messages">
            @if (desk.messages() === null) {
              @if (desk.messagesError(); as error) {
                <p>messages error: {{ error }}</p>
                <button type="button" data-testid="retry-messages" (click)="desk.retryMessages()">Retry</button>
              } @else {
                <p>loading messages</p>
              }
            } @else {
              @for (reply of desk.thread(); track $index) {
                <p data-testid="message">{{ reply.author }}: {{ reply.text }}</p>
              }
            }
          </div>
          @if (desk.next() !== null) {
            <button type="button" data-testid="next" (click)="desk.openNext()">Next</button>
          }
        </section>
      }
    </main>
  `,
})
export class App {
  protected readonly desk = inject(Desk);
  protected readonly filter = signal('');
  protected readonly inbox = computed(() => {
    const text = this.filter().toLowerCase();
    return this.desk.tickets().filter((ticket) => ticket.subject.toLowerCase().includes(text));
  });

  constructor() {
    this.desk.load();
  }

  protected onFilter(event: Event): void {
    this.filter.set((event.target as HTMLInputElement).value);
  }

  protected label(ticket: Ticket): string {
    const marks = [ticket.unread ? 'unread' : '', ticket.starred ? 'starred' : ''].filter(Boolean);
    return marks.length > 0 ? `${ticket.subject} (${marks.join(', ')})` : ticket.subject;
  }
}
