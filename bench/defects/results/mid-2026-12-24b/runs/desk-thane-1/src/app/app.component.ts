import { computed, defineComponent, html, repeat, when } from 'thane';
import { all, filter, notice, refresh, starredCount, unreadCount, view } from './desk.store.js';
import { TicketList } from './ticket-list.component.js';
import { TicketView } from './ticket-view.component.js';

export const App = defineComponent(() => {
  const found = computed(() => {
    const wanted = filter().toLowerCase();
    return all().filter((ticket) => ticket.subject.toLowerCase().includes(wanted));
  });
  const starred = computed(() => all().filter((ticket) => ticket.starred));
  const open = computed(() => {
    const shown = view();
    return typeof shown === 'number' ? [shown] : [];
  });

  return html`
    <header>
      <span data-testid="unread-count">${unreadCount()} unread</span>
      <span data-testid="starred-count">${starredCount()} starred</span>
      <button type="button" data-testid="tab-inbox" @click=${view('inbox')}>Inbox</button>
      <button type="button" data-testid="tab-starred" @click=${view('starred')}>Starred</button>
      <button type="button" data-testid="refresh" @click=${refresh}>Refresh</button>
      <p data-testid="notice">${notice()}</p>
    </header>
    <main>
      ${when(
        view() === 'inbox',
        html`
          <section data-testid="inbox">
            <input data-testid="filter" aria-label="filter" bind:value=${filter} />
            ${TicketList({ rows: found, none: 'no tickets' })}
          </section>
        `,
      )}
      ${when(
        view() === 'starred',
        html`<section data-testid="starred">${TicketList({ rows: starred, none: 'no starred tickets' })}</section>`,
      )}
      <div>${repeat(open(), (id) => TicketView({ id }), { key: (id) => id })}</div>
    </main>
  `;
});
