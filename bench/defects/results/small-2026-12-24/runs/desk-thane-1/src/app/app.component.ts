import { defineComponent, html, repeat, when } from 'thane';
import { TicketList } from './ticket-list.component.js';
import {
  filter,
  inboxRows,
  messages,
  nextTicket,
  notice,
  openedTicket,
  openTicket,
  refresh,
  replies,
  shownMessages,
  showTab,
  starredCount,
  starredRows,
  toggleStar,
  unreadCount,
  view,
} from './desk.store.js';

export const App = defineComponent(() => ({
  template: html`
    <header>
      <span data-testid="unread-count">${unreadCount()} unread</span>
      <span data-testid="starred-count">${starredCount()} starred</span>
      <button data-testid="tab-inbox" @click=${() => showTab('inbox')}>Inbox</button>
      <button data-testid="tab-starred" @click=${() => showTab('starred')}>Starred</button>
      <button data-testid="refresh" @click=${refresh}>Refresh</button>
      <p data-testid="notice">${notice()}</p>
    </header>
    ${when(
      view() === 'inbox',
      html`
        <section data-testid="inbox">
          <input data-testid="filter" bind:value=${filter} />
          ${TicketList({ rows: inboxRows, empty: 'no tickets' })}
        </section>
      `,
    )}
    ${when(
      view() === 'starred',
      html`<section data-testid="starred">${TicketList({ rows: starredRows, empty: 'no starred tickets' })}</section>`,
    )}
    ${when(
      view() === 'ticket',
      html`
        <section data-testid="ticket-view">
          ${when(
            openedTicket(),
            (t) => html`
              <h2 data-testid="subject">${t.subject}</h2>
              <button data-testid="star" @click=${() => toggleStar(t.id)}>${t.starred ? 'unstar' : 'star'}</button>
            `,
          )}
          <div data-testid="messages">
            ${when(
              messages.loading(),
              html`loading messages`,
              when(
                messages,
                html`
                  ${repeat(shownMessages(), (m) => html`<div data-testid="message">${m.author}: ${m.text}</div>`, { key: 'id' })}
                  ${repeat(replies(), (m) => html`<div data-testid="message">${m.author}: ${m.text}</div>`, { key: 'id' })}
                `,
                {
                  failed: html`
                    ${when(messages.error(), (error) => html`<p>messages error: ${error.message}</p>`)}
                    <button data-testid="retry-messages" @click=${messages.reload()}>Retry</button>
                  `,
                },
              ),
            )}
          </div>
          ${when(nextTicket(), (t) => html`<button data-testid="next" @click=${() => openTicket(t.id)}>next</button>`)}
        </section>
      `,
    )}
  `,
}));
