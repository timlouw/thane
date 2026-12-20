import { defineComponent, html, when } from 'thane';
import { refresh, showTab, notice, starredCount, unreadCount, view } from './desk.store.js';
import { Inbox, Starred } from './lists.component.js';
import { TicketView } from './ticket-view.component.js';

export const App = defineComponent(
  () => html`
    <header>
      <span data-testid="unread-count">${unreadCount()} unread</span>
      <span data-testid="starred-count">${starredCount()} starred</span>
      <button data-testid="tab-inbox" @click=${() => showTab('inbox')}>Inbox</button>
      <button data-testid="tab-starred" @click=${() => showTab('starred')}>Starred</button>
      <button data-testid="refresh" @click=${refresh}>Refresh</button>
      <span data-testid="notice">${notice()}</span>
    </header>
    ${when(view() === 'inbox', html`${Inbox({})}`)}
    ${when(view() === 'starred', html`${Starred({})}`)}
    ${when(view() === 'ticket', html`${TicketView({})}`)}
  `,
);
