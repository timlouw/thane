import { defineComponent, html, when } from 'thane';
import { filter, saveRead, saveStar, inboxRows, notice, refresh, show, starredCount, starredRows, unreadCount, view } from './desk.store.js';
import { TicketList } from './ticket-list.component.js';
import { TicketView } from './ticket-view.component.js';

export const App = defineComponent(
  () => html`
    <header>
      <span data-testid="unread-count">${unreadCount()} unread</span>
      <span data-testid="starred-count">${starredCount()} starred</span>
      <button data-testid="tab-inbox" @click=${show('inbox')}>Inbox</button>
      <button data-testid="tab-starred" @click=${show('starred')}>Starred</button>
      <button data-testid="refresh" @click=${refresh()}>Refresh</button>
      <span data-testid="notice">${notice()}</span>
      <span hidden>${saveStar.error()?.message}${saveRead.error()?.message}</span>
    </header>
    ${when(
      view() === 'inbox',
      html`<div data-testid="inbox">
        <input data-testid="filter" bind:value=${filter} />
        ${TicketList({ rows: inboxRows, empty: 'no tickets' })}
      </div>`,
      when(
        view() === 'starred',
        html`<div data-testid="starred">${TicketList({ rows: starredRows, empty: 'no starred tickets' })}</div>`,
        html`${TicketView({})}`,
      ),
    )}
  `,
);
