import { defineComponent, effect, html, repeat, when } from 'thane';
import type { Ticket } from '../api.js';
import { TicketView } from './ticket-view.component.js';
import {
  applyAnswer,
  firstError,
  inboxRows,
  label,
  loaded,
  notice,
  openId,
  openTicket,
  query,
  refresh,
  retry,
  show,
  starredCount,
  starredRows,
  tickets,
  toggleStar,
  unreadCount,
  view,
} from './desk.store.js';

// One row of the Inbox or the Starred view
export const TicketRow = defineComponent<{ ticket: Ticket }>(
  ({ props }) => html`
    <li>
      <span data-testid="ticket" @click=${openTicket(props.ticket.id)}>${label(props.ticket)}</span>
      <button data-testid="star" @click=${toggleStar(props.ticket.id)}>${props.ticket.starred ? 'unstar' : 'star'}</button>
    </li>
  `,
);

export const App = defineComponent(() => {
  effect(() => applyAnswer(tickets()));

  return {
    template: html`
      <header>
        <span data-testid="unread-count">${unreadCount()} unread</span>
        <span data-testid="starred-count">${starredCount()} starred</span>
        <button data-testid="tab-inbox" @click=${show('inbox')}>Inbox</button>
        <button data-testid="tab-starred" @click=${show('starred')}>Starred</button>
        <button data-testid="refresh" @click=${refresh()}>Refresh</button>
        <p data-testid="notice">${notice()}</p>
      </header>

      ${when(
        view() === 'inbox',
        html`<section data-testid="inbox">
          <input data-testid="filter" bind:value=${query} />
          ${when(!loaded() && firstError() === undefined, html`<p>loading tickets</p>`)}
          ${when(
            firstError(),
            (text) => html`<p>
              tickets error: ${text}
              <button data-testid="retry-tickets" @click=${retry()}>Retry</button>
            </p>`,
          )}
          ${when(
            loaded(),
            html`<ul>
              ${repeat(inboxRows(), (ticket) => TicketRow({ ticket }), {
                key: 'id',
                empty: html`<li>no tickets</li>`,
              })}
            </ul>`,
          )}
        </section>`,
      )}

      ${when(
        view() === 'starred',
        html`<section data-testid="starred">
          ${when(!loaded() && firstError() === undefined, html`<p>loading tickets</p>`)}
          ${when(
            firstError(),
            (text) => html`<p>
              tickets error: ${text}
              <button data-testid="retry-tickets" @click=${retry()}>Retry</button>
            </p>`,
          )}
          ${when(
            loaded(),
            html`<ul>
              ${repeat(starredRows(), (ticket) => TicketRow({ ticket }), {
                key: 'id',
                empty: html`<li>no starred tickets</li>`,
              })}
            </ul>`,
          )}
        </section>`,
      )}

      ${when(view() === 'ticket', html`${TicketView({ id: openId })}`)}
    `,
  };
});
