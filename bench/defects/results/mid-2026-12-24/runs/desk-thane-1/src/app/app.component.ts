import { computed, defineComponent, html, repeat, when } from 'thane';
import { TicketList } from './ticket-list.component.js';
import { TicketView } from './ticket-view.component.js';
import { all, filter, notice, openId, refresh, starredCount, unreadCount, view } from './tickets.store.js';

export const App = defineComponent(() => {
  const matching = computed(() => {
    const wanted = filter().toLowerCase();
    return all().filter((ticket) => ticket.subject.toLowerCase().includes(wanted));
  });
  const starred = computed(() => all().filter((ticket) => ticket.starred));
  // The open ticket as a list of one, keyed by its id: another ticket is another view
  const open = computed(() => (view() === 'ticket' ? [openId()] : []));

  return html`
    <header>
      <span data-testid="unread-count">${unreadCount()} unread</span>
      <span data-testid="starred-count">${starredCount()} starred</span>
      <button data-testid="tab-inbox" @click=${view('inbox')}>Inbox</button>
      <button data-testid="tab-starred" @click=${view('starred')}>Starred</button>
      <button data-testid="refresh" @click=${refresh}>Refresh</button>
      <p data-testid="notice">${notice()}</p>
    </header>
    ${when(
      view() === 'inbox',
      html`
        <section data-testid="inbox">
          <input data-testid="filter" bind:value=${filter} />
          ${TicketList({ rows: matching, none: 'no tickets' })}
        </section>
      `,
    )}
    ${when(
      view() === 'starred',
      html`<section data-testid="starred">${TicketList({ rows: starred, none: 'no starred tickets' })}</section>`,
    )}
    <div>${repeat(open(), (id) => TicketView({ id }), { key: (id) => id })}</div>
  `;
});
