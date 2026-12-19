import { defineComponent, html, repeat, when } from 'thane';
import {
  current, entries, filter, inboxRows, load, loadError, msgError, msgStatus, nextId, notice, openTicket,
  refresh, retryMessages, show, starredCount, starredRows, status, toggleStar, unreadCount, view,
} from './desk.store.js';

export const App = defineComponent(() => {
  load();
  return html`
    <header>
      <span data-testid="unread-count">${unreadCount()} unread</span>
      <span data-testid="starred-count">${starredCount()} starred</span>
      <button data-testid="tab-inbox" @click=${show('inbox')}>Inbox</button>
      <button data-testid="tab-starred" @click=${show('starred')}>Starred</button>
      <button data-testid="refresh" @click=${refresh}>Refresh</button>
      <p data-testid="notice">${notice()}</p>
    </header>
    ${when(
      view() === 'inbox',
      html`<section data-testid="inbox">
        <input data-testid="filter" bind:value=${filter} />
        ${when(
          status() === 'loading',
          html`<p>loading tickets</p>`,
          when(
            status() === 'error',
            html`<p>tickets error: ${loadError()} <button data-testid="retry-tickets" @click=${load}>retry</button></p>`,
            html`
              <ul>
                ${repeat(
                  inboxRows(),
                  (t) => html`<li>
                    <span data-testid="ticket" @click=${openTicket(t.id)}>${t.line}</span>
                    <button data-testid="star" @click=${toggleStar(t.id)}>${t.label}</button>
                  </li>`,
                  { key: 'id' },
                )}
              </ul>
              ${when(inboxRows().length === 0, html`<p>no tickets</p>`)}
            `,
          ),
        )}
      </section>`,
      when(
        view() === 'starred',
        html`<section data-testid="starred">
          ${when(
            status() === 'loading',
            html`<p>loading tickets</p>`,
            when(
              status() === 'error',
              html`<p>tickets error: ${loadError()} <button data-testid="retry-tickets" @click=${load}>retry</button></p>`,
              html`
                <ul>
                  ${repeat(
                    starredRows(),
                    (t) => html`<li>
                      <span data-testid="ticket" @click=${openTicket(t.id)}>${t.line}</span>
                      <button data-testid="star" @click=${toggleStar(t.id)}>${t.label}</button>
                    </li>`,
                    { key: 'id' },
                  )}
                </ul>
                ${when(starredRows().length === 0, html`<p>no starred tickets</p>`)}
              `,
            ),
          )}
        </section>`,
        html`<section data-testid="ticket-view">
          ${when(
            current(),
            (t) => html`<h2 data-testid="subject">${t.subject}</h2>
              <button data-testid="star" @click=${toggleStar(t.id)}>${t.label}</button>`,
          )}
          <div data-testid="messages">
            ${when(
              msgStatus() === 'loading',
              html`<p>loading messages</p>`,
              when(
                msgStatus() === 'error',
                html`<p>messages error: ${msgError()} <button data-testid="retry-messages" @click=${retryMessages}>retry</button></p>`,
                html`${repeat(entries(), (m) => html`<p data-testid="message">${m.line}</p>`, { key: 'k' })}`,
              ),
            )}
          </div>
          ${when(nextId(), (id) => html`<button data-testid="next" @click=${openTicket(id)}>next</button>`)}
        </section>`,
      ),
    )}
  `;
});
