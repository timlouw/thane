import { defineComponent, html, repeat, when } from 'thane';
import {
  allMessages, current, filter, inboxRows, label, loadTickets, loadingTickets, messages, nextTicket,
  notice, openId, openTicket, refresh, retryMessages, retryTickets, showTab, starredCount, starredRows,
  tickersError, toggleStar, unreadCount, view,
} from './desk.store.js';

loadTickets();

const Inbox = defineComponent(
  () => html`
    <section data-testid="inbox">
      <input data-testid="filter" bind:value=${filter} />
      ${when(
        tickersError(),
        (e) => html`<p>tickets error: ${e.message}</p><button data-testid="retry-tickets" @click=${retryTickets}>retry</button>`,
        when(
          loadingTickets(),
          html`<p>loading tickets</p>`,
          html`
            <ul>
              ${repeat(
                inboxRows(),
                (t) => html`
                  <li>
                    <span data-testid="ticket" @click=${() => openTicket(t.id)}>${label(t)}</span>
                    <button data-testid="star" @click=${() => toggleStar(t.id)}>${t.starred ? 'unstar' : 'star'}</button>
                  </li>
                `,
                { key: 'id' },
              )}
            </ul>
            ${when(inboxRows().length === 0, html`<p>no tickets</p>`)}
          `,
        ),
      )}
    </section>
  `,
);

const Starred = defineComponent(
  () => html`
    <section data-testid="starred">
      ${when(
        tickersError(),
        (e) => html`<p>tickets error: ${e.message}</p><button data-testid="retry-tickets" @click=${retryTickets}>retry</button>`,
        when(
          loadingTickets(),
          html`<p>loading tickets</p>`,
          html`
            <ul>
              ${repeat(
                starredRows(),
                (t) => html`
                  <li>
                    <span data-testid="ticket" @click=${() => openTicket(t.id)}>${label(t)}</span>
                    <button data-testid="star" @click=${() => toggleStar(t.id)}>${t.starred ? 'unstar' : 'star'}</button>
                  </li>
                `,
                { key: 'id' },
              )}
            </ul>
            ${when(starredRows().length === 0, html`<p>no starred tickets</p>`)}
          `,
        ),
      )}
    </section>
  `,
);

const TicketView = defineComponent(
  () => html`
    <section data-testid="ticket-view">
      ${when(
        current(),
        (t) => html`
          <h2 data-testid="subject">${t.subject}</h2>
          <button data-testid="star" @click=${() => toggleStar(t.id)}>${t.starred ? 'unstar' : 'star'}</button>
        `,
      )}
      ${when(
        messages.loading(),
        html`<p data-testid="messages">loading messages</p>`,
        when(
          messages.error(),
          (e) => html`<p data-testid="messages">messages error: ${e.message}</p><button data-testid="retry-messages" @click=${retryMessages}>retry</button>`,
          html`
            <div data-testid="messages">
              ${repeat(allMessages(), (m) => html`<p data-testid="message">${m.author}: ${m.text}</p>`, { key: 'k' })}
            </div>
          `,
        ),
      )}
      ${when(nextTicket(), (n) => html`<button data-testid="next" @click=${() => openTicket(n.id)}>next</button>`)}
    </section>
  `,
);

export const App = defineComponent(
  () => html`
    <header>
      <span data-testid="unread-count">${unreadCount()} unread</span>
      <span data-testid="starred-count">${starredCount()} starred</span>
      <button data-testid="tab-inbox" @click=${() => showTab('inbox')}>Inbox</button>
      <button data-testid="tab-starred" @click=${() => showTab('starred')}>Starred</button>
      <button data-testid="refresh" @click=${refresh}>Refresh</button>
      <span data-testid="notice">${notice()}</span>
    </header>
    ${when(view() === 'inbox', html`${Inbox({})}`)}
    ${when(view() === 'starred', html`${Starred({})}`)}
    ${when(view() === 'ticket', html`${TicketView({})}`)}
  `,
);
void openId;
