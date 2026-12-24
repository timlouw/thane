import { computed, defineComponent, html, repeat, when } from 'thane';
import { all, filter, notice, openings, refresh, showTab, tab } from './desk.store.js';
import { TicketList } from './ticket-list.component.js';
import { TicketView } from './ticket-view.component.js';

export const App = defineComponent(() => {
  const unread = computed(() => all().filter((ticket) => ticket.unread).length);
  const starred = computed(() => all().filter((ticket) => ticket.starred));
  const matching = computed(() => {
    const text = filter().toLowerCase();
    return all().filter((ticket) => ticket.subject.toLowerCase().includes(text));
  });

  return html`
    <header>
      <span data-testid="unread-count">${unread()} unread</span>
      <span data-testid="starred-count">${starred().length} starred</span>
      <button data-testid="tab-inbox" @click=${showTab('inbox')}>Inbox</button>
      <button data-testid="tab-starred" @click=${showTab('starred')}>Starred</button>
      <button data-testid="refresh" @click=${refresh}>refresh</button>
      <p data-testid="notice">${notice()}</p>
    </header>
    ${when(
      openings().length === 0 && tab() === 'inbox',
      html`
        <section data-testid="inbox">
          <input data-testid="filter" bind:value=${filter} />
          ${TicketList({ rows: matching, none: 'no tickets' })}
        </section>
      `,
    )}
    ${when(
      openings().length === 0 && tab() === 'starred',
      html`<section data-testid="starred">${TicketList({ rows: starred, none: 'no starred tickets' })}</section>`,
    )}
    <main>${repeat(openings(), (opening) => TicketView({ id: opening.id }), { key: 'n' })}</main>
  `;
});
