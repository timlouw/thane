import { defineComponent, html, when } from 'thane';
import { filter, inboxRows, refresh, notice, starredRows, unreadCount, starredCount, view, errors } from './desk.store.js';
import { TicketRows } from './ticket-rows.component.js';
import { TicketView } from './ticket-view.component.js';

export const App = defineComponent(() => {
  return html`
    <header>
      <span data-testid="unread-count">${unreadCount()} unread</span>
      <span data-testid="starred-count">${starredCount()} starred</span>
      <button data-testid="tab-inbox" @click=${view('inbox')}>Inbox</button>
      <button data-testid="tab-starred" @click=${view('starred')}>Starred</button>
      <button data-testid="refresh" @click=${refresh}>Refresh</button>
      <span data-testid="notice" title="${errors()?.message}">${notice()}</span>
    </header>
    ${when(
      view() === 'inbox',
      html`
        <section data-testid="inbox">
          <input data-testid="filter" bind:value=${filter} />
          ${TicketRows({ rows: inboxRows, none: 'no tickets' })}
        </section>
      `,
    )}
    ${when(
      view() === 'starred',
      html`<section data-testid="starred">${TicketRows({ rows: starredRows, none: 'no starred tickets' })}</section>`,
    )}
    ${when(view() === 'ticket', html`${TicketView({})}`)}
  `;
});
