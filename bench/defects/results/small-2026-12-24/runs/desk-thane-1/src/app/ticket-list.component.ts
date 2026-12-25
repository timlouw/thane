import { defineComponent, html, repeat, when, type ReadonlySignal } from 'thane';
import type { Ticket } from '../api.js';
import { openTicket, toggleStar, tickets } from './desk.store.js';

const flags = (t: Ticket) => (t.unread && t.starred ? ' (unread, starred)' : t.unread ? ' (unread)' : t.starred ? ' (starred)' : '');

/** The tickets of a list, with its loading and failure; shown by the Inbox and the Starred view */
export const TicketList = defineComponent<{ rows: ReadonlySignal<Ticket[]>; empty: string }>(({ props }) => ({
  template: html`
    ${when(
      tickets,
      html`
        <ul>
          ${repeat(
            props.rows(),
            (t) => html`
              <li>
                <span data-testid="ticket" @click=${() => openTicket(t.id)}>${t.subject}${flags(t)}</span>
                <button data-testid="star" @click=${() => toggleStar(t.id)}>${t.starred ? 'unstar' : 'star'}</button>
              </li>
            `,
            { key: 'id' },
          )}
        </ul>
        ${when(props.rows().length === 0, html`<p>${props.empty}</p>`)}
      `,
      {
        loading: html`<p>loading tickets</p>`,
        failed: html`
          ${when(tickets.error(), (error) => html`<p>tickets error: ${error.message}</p>`)}
          <button data-testid="retry-tickets" @click=${tickets.reload()}>Retry</button>
        `,
      },
    )}
  `,
}));
