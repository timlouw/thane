import { computed, defineComponent, html, repeat, when } from 'thane';
import {
  filter,
  filtered,
  notice,
  openId,
  refresh,
  reread,
  showTab,
  starredCount,
  starredTickets,
  tab,
  tickets,
  unreadCount,
} from './desk.store.js';
import { TicketList } from './ticket-list.component.js';
import { TicketView } from './ticket-view.component.js';

export const App = defineComponent(() => {
  const opened = computed(() => {
    const id = openId();
    return id === undefined ? [] : [id];
  });

  return html`
    <header>
      <span data-testid="unread-count">${unreadCount()} unread</span>
      <span data-testid="starred-count">${starredCount()} starred</span>
      <button data-testid="tab-inbox" @click=${showTab('inbox')}>Inbox</button>
      <button data-testid="tab-starred" @click=${showTab('starred')}>Starred</button>
      <button data-testid="refresh" @click=${refresh}>Refresh</button>
      <p data-testid="notice">${notice()}</p>
    </header>
    ${when(
      openId() === undefined && tab() === 'inbox',
      html`
        <section data-testid="inbox">
          <input data-testid="filter" aria-label="Filter" bind:value=${filter} />
          ${when(tickets, html`<div>${TicketList({ rows: filtered, none: 'no tickets' })}</div>`, {
            loading: html`<p>loading tickets</p>`,
            failed: html`
              <div>
                <p>tickets error: ${tickets.error()?.message}</p>
                <button data-testid="retry-tickets" @click=${reread}>Retry</button>
              </div>
            `,
          })}
        </section>
      `,
    )}
    ${when(
      openId() === undefined && tab() === 'starred',
      html`
        <section data-testid="starred">
          ${when(tickets, html`<div>${TicketList({ rows: starredTickets, none: 'no starred tickets' })}</div>`, {
            loading: html`<p>loading tickets</p>`,
            failed: html`
              <div>
                <p>tickets error: ${tickets.error()?.message}</p>
                <button data-testid="retry-tickets" @click=${reread}>Retry</button>
              </div>
            `,
          })}
        </section>
      `,
    )}
    <main>${repeat(opened(), (id) => TicketView({ id }), { key: (id) => id })}</main>
  `;
});
