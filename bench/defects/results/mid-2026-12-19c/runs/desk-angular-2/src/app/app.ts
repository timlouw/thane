import { Component, inject } from '@angular/core';
import { Desk } from './desk';
import { Inbox, Starred, TicketView } from './views';

@Component({
  selector: 'app-root',
  imports: [Inbox, Starred, TicketView],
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
        <app-inbox />
      }
      @case ('starred') {
        <app-starred />
      }
      @case ('ticket') {
        <app-ticket-view />
      }
    }
  `,
})
export class App {
  protected readonly desk = inject(Desk);
}
