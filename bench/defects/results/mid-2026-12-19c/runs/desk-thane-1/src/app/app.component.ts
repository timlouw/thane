import { defineComponent, html, repeat, when } from 'thane';
import {
  current, filter, goInbox, goStarred, inboxRows, label, load, messageRows, msgState, nextTicket, notice, openTicket,
  refresh, retryMessages, retryTickets, starredCount, starredRows, status, statusError, toggleStar, unreadCount, view,
} from './desk.store.js';

load();

export const App = defineComponent(() => {
  return html`
    <header>
      <span data-testid="unread-count">${unreadCount()} unread</span>
      <span data-testid="starred-count">${starredCount()} starred</span>
      <button data-testid="tab-inbox" @click=${goInbox()}>Inbox</button>
      <button data-testid="tab-starred" @click=${goStarred()}>Starred</button>
      <button data-testid="refresh" @click=${refresh()}>Refresh</button>
      <span data-testid="notice">${notice()}</span>
    </header>
    ${when(
      view() === 'inbox',
      html`<div data-testid="inbox">
        <input data-testid="filter" bind:value=${filter} />
        ${when(
          status() === 'ready',
          html`<ul>
            ${repeat(
              inboxRows(),
              (t) => html`<li>
                <span data-testid="ticket" @click=${openTicket(t.id)}>${label(t)}</span>
                <button data-testid="star" @click=${toggleStar(t.id)}>${t.starred ? 'unstar' : 'star'}</button>
              </li>`,
              { key: 'id', empty: html`<li>no tickets</li>` },
            )}
          </ul>`,
          when(
            status() === 'error',
            html`<p>tickets error: ${statusError()}</p>
              <button data-testid="retry-tickets" @click=${retryTickets()}>Retry</button>`,
            html`<p>loading tickets</p>`,
          ),
        )}
      </div>`,
      when(
        view() === 'starred',
        html`<div data-testid="starred">
          ${when(
            status() === 'ready',
            html`<ul>
              ${repeat(
                starredRows(),
                (t) => html`<li>
                  <span data-testid="ticket" @click=${openTicket(t.id)}>${label(t)}</span>
                  <button data-testid="star" @click=${toggleStar(t.id)}>${t.starred ? 'unstar' : 'star'}</button>
                </li>`,
                { key: 'id', empty: html`<li>no starred tickets</li>` },
              )}
            </ul>`,
            when(
              status() === 'error',
              html`<p>tickets error: ${statusError()}</p>
                <button data-testid="retry-tickets" @click=${retryTickets()}>Retry</button>`,
              html`<p>loading tickets</p>`,
            ),
          )}
        </div>`,
        html`<div data-testid="ticket-view">
          ${when(
            current(),
            (t) => html`<div>
              <span data-testid="subject">${t.subject}</span>
              <button data-testid="star" @click=${toggleStar(t.id)}>${t.starred ? 'unstar' : 'star'}</button>
            </div>`,
          )}
          <div data-testid="messages">
            ${when(
              msgState().status === 'ready',
              html`<div>
                ${repeat(messageRows(), (m) => html`<div data-testid="message">${m.label}</div>`, { key: 'key' })}
              </div>`,
              when(
                msgState().status === 'error',
                html`<div>
                  <p>messages error: ${msgState().error}</p>
                  <button data-testid="retry-messages" @click=${retryMessages()}>Retry</button>
                </div>`,
                html`<p>loading messages</p>`,
              ),
            )}
          </div>
          ${when(nextTicket(), (n) => html`<button data-testid="next" @click=${openTicket(n.id)}>Next</button>`)}
        </div>`,
      ),
    )}
  `;
});
