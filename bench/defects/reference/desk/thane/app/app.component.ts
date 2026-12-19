// The reference support desk in Thane: a header that is always shown, and under it one view at a time. The state
// is a store (desk.store.ts) that every view reads, so a star or a read mark shows at once everywhere, and what a
// view shows does not go with the view.
import { defineComponent, html, when } from 'thane';
import { filter, matching, notice, openId, refresh, starredTickets, unreadCount, view } from './desk.store.js';
import { TicketRows } from './ticket-rows.component.js';
import { TicketView } from './ticket-view.component.js';

export const App = defineComponent(
  () => html`
    <header>
      <p>
        <span data-testid="unread-count">${unreadCount()} unread</span>
        <span data-testid="starred-count">${starredTickets().length} starred</span>
      </p>
      <nav>
        <button data-testid="tab-inbox" @click=${view('inbox')}>Inbox</button>
        <button data-testid="tab-starred" @click=${view('starred')}>Starred</button>
        <button data-testid="refresh" @click=${refresh}>Refresh</button>
      </nav>
      <p data-testid="notice">${notice()}</p>
    </header>
    ${when(
      view() === 'inbox',
      html`
        <section data-testid="inbox">
          <input data-testid="filter" bind:value=${filter} />
          ${TicketRows({ rows: matching, empty: 'no tickets' })}
        </section>
      `,
    )}
    ${when(
      view() === 'starred',
      html`
        <section data-testid="starred">${TicketRows({ rows: starredTickets, empty: 'no starred tickets' })}</section>
      `,
    )}
    ${when(view() === 'ticket', html`${TicketView({ id: openId })}`)}
  `,
);
