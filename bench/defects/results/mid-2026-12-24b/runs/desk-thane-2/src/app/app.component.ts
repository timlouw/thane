import { computed, defineComponent, html, repeat, when } from 'thane';
import { all, current, filter, list, notice, refresh, show, starredCount, unreadCount } from './desk.store.js';
import { TicketList } from './ticket-list.component.js';
import { TicketView } from './ticket-view.component.js';

export const App = defineComponent(() => {
  const inbox = computed(() => all().filter((ticket) => ticket.subject.toLowerCase().includes(filter().toLowerCase())));
  const starred = computed(() => all().filter((ticket) => ticket.starred));
  const opened = computed(() => {
    const ticket = current();
    return ticket ? [ticket] : [];
  });

  return html`
    <header>
      <span data-testid="unread-count">${unreadCount()} unread</span>
      <span data-testid="starred-count">${starredCount()} starred</span>
      <button data-testid="tab-inbox" @click=${show('inbox')}>Inbox</button>
      <button data-testid="tab-starred" @click=${show('starred')}>Starred</button>
      <button data-testid="refresh" @click=${refresh()}>Refresh</button>
      <p data-testid="notice">${notice()}</p>
    </header>
    ${when(
      current() === null && list() === 'inbox',
      html`
        <section data-testid="inbox">
          <input data-testid="filter" bind:value=${filter} />
          ${TicketList({ rows: inbox, none: 'no tickets' })}
        </section>
      `,
    )}
    ${when(
      current() === null && list() === 'starred',
      html`<section data-testid="starred">${TicketList({ rows: starred, none: 'no starred tickets' })}</section>`,
    )}
    <div>${repeat(opened(), (ticket) => TicketView({ id: ticket.id }), { key: 'opening' })}</div>
  `;
});
