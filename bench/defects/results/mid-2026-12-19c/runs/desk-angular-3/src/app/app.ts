import { Component, inject } from '@angular/core';
import { Desk } from './desk';
import { TicketList } from './ticket-list';

@Component({
  selector: 'app-root',
  imports: [TicketList],
  template: `
    <header>
      <span data-testid="unread-count">{{ desk.unreadCount() }} unread</span>
      <span data-testid="starred-count">{{ desk.starredCount() }} starred</span>
      <button type="button" data-testid="tab-inbox" (click)="desk.show('inbox')">Inbox</button>
      <button type="button" data-testid="tab-starred" (click)="desk.show('starred')">Starred</button>
      <button type="button" data-testid="refresh" (click)="desk.refresh()">Refresh</button>
      <p data-testid="notice">{{ desk.notice() }}</p>
    </header>
    @switch (desk.view()) {
      @case ('inbox') {
        <section data-testid="inbox">
          <input
            data-testid="filter"
            type="text"
            aria-label="Filter"
            [value]="desk.filter()"
            (input)="onFilter($event)"
          />
          <app-ticket-list [rows]="desk.visible()" empty="no tickets" />
        </section>
      }
      @case ('starred') {
        <section data-testid="starred">
          <app-ticket-list [rows]="desk.starredList()" empty="no starred tickets" />
        </section>
      }
      @case ('ticket') {
        <section data-testid="ticket-view">
          @if (desk.current(); as t) {
            <h2 data-testid="subject">{{ t.subject }}</h2>
            <button type="button" data-testid="star" (click)="desk.toggleStar(t.id)">{{ t.starred ? 'unstar' : 'star' }}</button>
          }
          @if (desk.nextId() !== null) {
            <button type="button" data-testid="next" (click)="desk.next()">next</button>
          }
          <div data-testid="messages">
            @if (desk.messagesError()) {
              <p>messages error: {{ desk.messagesError() }}</p>
              <button type="button" data-testid="retry-messages" (click)="retryMessages()">retry</button>
            } @else if (desk.loaded() === null) {
              <p>loading messages</p>
            } @else {
              @for (m of desk.messages(); track $index) {
                <p data-testid="message">{{ m.author }}: {{ m.text }}</p>
              }
            }
          </div>
        </section>
      }
    }
  `,
})
export class App {
  protected readonly desk = inject(Desk);

  protected onFilter(e: Event): void {
    this.desk.filter.set((e.target as HTMLInputElement).value);
  }

  protected retryMessages(): void {
    const id = this.desk.openId();
    if (id !== null) this.desk.loadMessages(id);
  }
}
