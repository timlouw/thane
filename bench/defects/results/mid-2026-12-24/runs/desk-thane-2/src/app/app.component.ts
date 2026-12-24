import { computed, defineComponent, html, repeat, when } from 'thane';
import {
  filter,
  filtered,
  notice,
  openId,
  refresh,
  showTab,
  starred,
  starredCount,
  tab,
  unreadCount,
} from './desk.store.js';
import { TicketList } from './ticket-list.component.js';
import { TicketView } from './ticket-view.component.js';

export const App = defineComponent(() => {
  const view = computed(() => (openId() === undefined ? tab() : 'ticket'));
  // At most one visit, keyed by its ticket
  const visits = computed(() => {
    const id = openId();
    return id === undefined ? [] : [{ id }];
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
      view() === 'inbox',
      html`
        <section data-testid="inbox">
          <input data-testid="filter" bind:value=${filter} />
          ${TicketList({ rows: filtered, none: 'no tickets' })}
        </section>
      `,
    )}
    ${when(
      view() === 'starred',
      html`<section data-testid="starred">${TicketList({ rows: starred, none: 'no starred tickets' })}</section>`,
    )}
    ${repeat(visits(), (visit) => TicketView({ id: visit.id }), { key: 'id' })}
  `;
});
