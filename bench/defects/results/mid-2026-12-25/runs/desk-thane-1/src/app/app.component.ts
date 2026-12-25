import { computed, defineComponent, html, repeat, when } from 'thane';
import {
  all,
  filter,
  notice,
  opening,
  refresh,
  show,
  starredCount,
  tab,
  tickets,
  unreadCount,
  type Opening,
} from './desk.store.js';
import { TicketRow, TicketsStatus } from './ticket-list.component.js';
import { TicketView } from './ticket-view.component.js';

export const App = defineComponent(() => {
  const matching = computed(() => {
    const text = filter().toLowerCase();
    return all().filter((ticket) => ticket.subject.toLowerCase().includes(text));
  });
  const starred = computed(() => all().filter((ticket) => ticket.starred));
  const opened = computed((): Opening[] => {
    const current = opening();
    return current ? [current] : [];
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
    <main>
      ${when(
        !opening() && tab() === 'inbox',
        html`
          <section data-testid="inbox">
            <input data-testid="filter" aria-label="Filter" bind:value=${filter} />
            ${TicketsStatus({})}
            ${when(
              tickets() !== undefined,
              html`
                <div>
                  ${repeat(matching(), (ticket) => TicketRow({ ticket }), { key: 'id', empty: html`<p>no tickets</p>` })}
                </div>
              `,
            )}
          </section>
        `,
      )}
      ${when(
        !opening() && tab() === 'starred',
        html`
          <section data-testid="starred">
            ${TicketsStatus({})}
            ${when(
              tickets() !== undefined,
              html`
                <div>
                  ${repeat(starred(), (ticket) => TicketRow({ ticket }), {
                    key: 'id',
                    empty: html`<p>no starred tickets</p>`,
                  })}
                </div>
              `,
            )}
          </section>
        `,
      )}
      <div>${repeat(opened(), (current) => TicketView({ opening: current }), { key: 'seq' })}</div>
    </main>
  `;
});
