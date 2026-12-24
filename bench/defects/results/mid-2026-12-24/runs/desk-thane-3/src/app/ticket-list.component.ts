import { defineComponent, html, repeat, when, type ReadonlySignal } from 'thane';
import type { Ticket } from '../api.js';
import { openTicket, tickets, toggleStar } from './desk.store.js';

const label = (ticket: Ticket) => {
  const marks = [ticket.unread ? 'unread' : '', ticket.starred ? 'starred' : ''].filter(Boolean).join(', ');
  return marks ? `${ticket.subject} (${marks})` : ticket.subject;
};

export const TicketList = defineComponent<{ rows: ReadonlySignal<Ticket[]>; none: string }>(
  ({ props }) => html`
    ${when(
      tickets,
      html`
        <ul>
          ${repeat(
            props.rows(),
            (ticket) => html`
              <li>
                <span data-testid="ticket" @click=${openTicket(ticket.id)}>${label(ticket)}</span>
                <button data-testid="star" @click=${toggleStar(ticket.id)}>${ticket.starred ? 'unstar' : 'star'}</button>
              </li>
            `,
            { key: 'id' },
          )}
        </ul>
        ${when(props.rows().length === 0, html`<p>${props.none}</p>`)}
      `,
      {
        loading: html`<p>loading tickets</p>`,
        failed: html`
          <p>tickets error: ${tickets.error()?.message}</p>
          <button data-testid="retry-tickets" @click=${tickets.reload()}>retry</button>
        `,
      },
    )}
  `,
);
