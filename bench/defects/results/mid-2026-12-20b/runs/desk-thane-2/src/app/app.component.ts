import { defineComponent, html, repeat, when } from 'thane';
import {
  current, filter, filtered, messages, nextId, notice, open, read, refresh, replies, retryMessages, retryTickets,
  show, starredCount, starredList, tickets, toggleStar, unreadCount, view,
} from './desk.store.js';

export const App = defineComponent(() => {
  return html`
    <header>
      <span data-testid="unread-count">${unreadCount()} unread</span>
      <span data-testid="starred-count">${starredCount()} starred</span>
      <button data-testid="tab-inbox" @click=${show('inbox')}>Inbox</button>
      <button data-testid="tab-starred" @click=${show('starred')}>Starred</button>
      <button data-testid="refresh" @click=${refresh()}>Refresh</button>
      <p data-testid="notice">${notice()}</p>
      <i hidden>${toggleStar.error()?.message}${read.error()?.message}</i>
    </header>
    ${when(
      view() === 'inbox',
      html`
        <section data-testid="inbox">
          <input data-testid="filter" bind:value=${filter} />
          ${when(
            tickets,
            html`
              <ul>
                ${repeat(
                  filtered(),
                  (t) => html`
                    <li>
                      <span data-testid="ticket" @click=${open(t.id)}
                        >${t.subject}${t.unread && t.starred ? ' (unread, starred)' : t.unread ? ' (unread)' : t.starred ? ' (starred)' : ''}</span
                      >
                      <button data-testid="star" @click=${toggleStar(t.id)}>${t.starred ? 'unstar' : 'star'}</button>
                    </li>
                  `,
                  { key: 'id' },
                )}
              </ul>
              ${when(filtered().length === 0, html`<p>no tickets</p>`)}
            `,
            {
              loading: html`<p>loading tickets</p>`,
              failed: html`<p>tickets error: ${tickets.error()?.message}</p>
                <button data-testid="retry-tickets" @click=${retryTickets()}>Retry</button>`,
            },
          )}
        </section>
      `,
    )}
    ${when(
      view() === 'starred',
      html`
        <section data-testid="starred">
          ${when(
            tickets,
            html`
              <ul>
                ${repeat(
                  starredList(),
                  (t) => html`
                    <li>
                      <span data-testid="ticket" @click=${open(t.id)}
                        >${t.subject}${t.unread && t.starred ? ' (unread, starred)' : t.unread ? ' (unread)' : t.starred ? ' (starred)' : ''}</span
                      >
                      <button data-testid="star" @click=${toggleStar(t.id)}>${t.starred ? 'unstar' : 'star'}</button>
                    </li>
                  `,
                  { key: 'id' },
                )}
              </ul>
              ${when(starredList().length === 0, html`<p>no starred tickets</p>`)}
            `,
            {
              loading: html`<p>loading tickets</p>`,
              failed: html`<p>tickets error: ${tickets.error()?.message}</p>
                <button data-testid="retry-tickets" @click=${retryTickets()}>Retry</button>`,
            },
          )}
        </section>
      `,
    )}
    ${when(
      view() === 'ticket',
      html`
        <section data-testid="ticket-view">
          ${when(
            current(),
            (t) => html`
              <h2 data-testid="subject">${t.subject}</h2>
              <button data-testid="star" @click=${toggleStar(t.id)}>${t.starred ? 'unstar' : 'star'}</button>
            `,
          )}
          <div data-testid="messages">
            ${when(
              messages.loading(),
              html`<p>loading messages</p>`,
              when(
                messages,
                html`
                  ${repeat(
                    messages() ?? [],
                    (m) => html`<p data-testid="message">${m.author}: ${m.text}</p>`,
                    { key: 'id' },
                  )}
                  ${repeat(
                    replies(),
                    (m) => html`<p data-testid="message">${m.author}: ${m.text}</p>`,
                    { key: 'id' },
                  )}
                `,
                {
                  failed: html`<p>messages error: ${messages.error()?.message}</p>
                    <button data-testid="retry-messages" @click=${retryMessages()}>Retry</button>`,
                },
              ),
            )}
          </div>
          ${when(nextId() !== undefined, html`<button data-testid="next" @click=${open(nextId() ?? 0)}>Next</button>`)}
        </section>
      `,
    )}
  `;
});
