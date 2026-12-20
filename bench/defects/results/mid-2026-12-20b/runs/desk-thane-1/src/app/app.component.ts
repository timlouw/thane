import { defineComponent, html, repeat, when } from 'thane';
import {
  current,
  filter,
  inboxRows,
  lines,
  loadError,
  loadState,
  loadTickets,
  messagesError,
  messagesState,
  nextId,
  notice,
  openTicket,
  refresh,
  retryMessages,
  showTab,
  starOpen,
  starredCount,
  starredRows,
  toggleStar,
  unreadCount,
  view,
} from './desk.store.js';

const label = (ticket: { subject: string; unread: boolean; starred: boolean }): string => {
  const marks = [ticket.unread ? 'unread' : '', ticket.starred ? 'starred' : ''].filter(Boolean).join(', ');
  return marks ? `${ticket.subject} (${marks})` : ticket.subject;
};

export const App = defineComponent(() => {
  const gate = html`
    <div>
      ${when(loadState() === 'loading', html`<p>loading tickets</p>`)}
      ${when(
        loadState() === 'error',
        html`<div><p>tickets error: ${loadError()}</p><button data-testid="retry-tickets" @click=${loadTickets()}>retry</button></div>`,
      )}
    </div>
  `;
  const noTickets = html`<li>no tickets</li>`;
  const noStarred = html`<li>no starred tickets</li>`;

  return {
    template: html`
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
          ${gate}
          ${when(
            loadState() === 'ready',
            html`
              <ul>
                ${repeat(
                  inboxRows(),
                  (t) => html`
                    <li>
                      <span data-testid="ticket" @click=${openTicket(t.id)}>${label(t)}</span>
                      <button data-testid="star" @click=${toggleStar(t.id)}>${t.starred ? 'unstar' : 'star'}</button>
                    </li>
                  `,
                  { key: 'id', empty: noTickets },
                )}
              </ul>
            `,
          )}
        </section>
      `,
      when(
        view() === 'starred',
        html`
          <section data-testid="starred">
            ${gate}
            ${when(
              loadState() === 'ready',
              html`
                <ul>
                  ${repeat(
                    starredRows(),
                    (t) => html`
                      <li>
                        <span data-testid="ticket" @click=${openTicket(t.id)}>${label(t)}</span>
                        <button data-testid="star" @click=${toggleStar(t.id)}>${t.starred ? 'unstar' : 'star'}</button>
                      </li>
                    `,
                    { key: 'id', empty: noStarred },
                  )}
                </ul>
              `,
            )}
          </section>
        `,
        html`
          <section data-testid="ticket-view">
            <h2 data-testid="subject">${current()?.subject ?? ''}</h2>
            <button data-testid="star" @click=${starOpen}>${current()?.starred ? 'unstar' : 'star'}</button>
            ${when(nextId(), (id) => html`<button data-testid="next" @click=${openTicket(id)}>next</button>`)}
            <div data-testid="messages">
              ${when(messagesState() === 'loading', html`<p>loading messages</p>`)}
              ${when(
                messagesState() === 'error',
                html`<div><p>messages error: ${messagesError()}</p><button data-testid="retry-messages" @click=${retryMessages}>retry</button></div>`,
              )}
              ${when(
                messagesState() === 'ready',
                html`
                  <div>
                    ${repeat(
                      lines(),
                      (m) => html`<p data-testid="message">${m.author}: ${m.text}</p>`,
                      { key: 'k' },
                    )}
                  </div>
                `,
              )}
            </div>
          </section>
        `,
      ),
    )}
  `,
    onMount: () => {
      loadTickets();
    },
  };
});
