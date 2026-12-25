import { defineComponent, html, repeat, when } from 'thane';
import { TicketList } from './ticket-list.component.js';
import {
  failure,
  hasNext,
  inboxRows,
  messagesOf,
  openedTicket,
  openNext,
  page,
  refresh,
  showPage,
  starredCount,
  starredRows,
  subjectFilter,
  thread,
  toggleOpen,
  unreadCount,
} from './desk.store.js';

export const App = defineComponent(() => html`
  <header>
    <span data-testid="unread-count">${unreadCount()} unread</span>
    <span data-testid="starred-count">${starredCount()} starred</span>
    <button data-testid="tab-inbox" @click=${showPage('inbox')}>Inbox</button>
    <button data-testid="tab-starred" @click=${showPage('starred')}>Starred</button>
    <button data-testid="refresh" @click=${refresh}>Refresh</button>
    <p data-testid="notice">${failure()}</p>
  </header>
  ${when(
    page() === 'inbox',
    html`
      <section data-testid="inbox">
        <input data-testid="filter" bind:value=${subjectFilter} />
        ${TicketList({ rows: inboxRows, empty: 'no tickets' })}
      </section>
    `,
  )}
  ${when(
    page() === 'starred',
    html`
      <section data-testid="starred">
        ${TicketList({ rows: starredRows, empty: 'no starred tickets' })}
      </section>
    `,
  )}
  ${when(
    page() === 'ticket',
    html`
      <section data-testid="ticket-view">
        <h2 data-testid="subject">${openedTicket()?.subject ?? ''}</h2>
        <button data-testid="star" @click=${toggleOpen}>${openedTicket()?.starred ? 'unstar' : 'star'}</button>
        <div data-testid="messages">
          ${when(
            messagesOf.loading(),
            html`<p>loading messages</p>`,
            when(
              messagesOf,
              html`${repeat(thread(), (message) => html`<p data-testid="message">${message.author}: ${message.text}</p>`, { key: 'id' })}`,
              {
                failed: html`<p>messages error: ${messagesOf.error()?.message ?? ''}</p>
                  <button data-testid="retry-messages" @click=${messagesOf.reload()}>Retry</button>`,
              },
            ),
          )}
        </div>
        ${when(hasNext(), html`<button data-testid="next" @click=${openNext}>next</button>`)}
      </section>
    `,
  )}
`);
