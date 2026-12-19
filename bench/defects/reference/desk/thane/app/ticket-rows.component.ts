// The rows of a list of tickets, for the Inbox and the Starred view: `loading tickets` until the first answer, and
// the failure of that answer with its retry.
import { defineComponent, html, repeat, when, type ReadonlySignal } from 'thane';
import type { Ticket } from '../api.js';
import { open, star, tickets } from './desk.store.js';

const label = (ticket: Ticket): string => {
  const marks = [ticket.unread ? 'unread' : '', ticket.starred ? 'starred' : ''].filter(Boolean);
  return marks.length === 0 ? ticket.subject : `${ticket.subject} (${marks.join(', ')})`;
};

export const TicketRows = defineComponent<{ rows: ReadonlySignal<Ticket[]>; empty: string }>(
  ({ props }) => html`
    ${when(
      tickets(),
      html`
        ${when(props.rows().length === 0, html`<p>${props.empty}</p>`)}
        <ul>
          ${repeat(
            props.rows(),
            (ticket) => html`
              <li>
                <span data-testid="ticket" @click=${open(ticket)}>${label(ticket)}</span>
                <button data-testid="star" @click=${star(ticket)}>${ticket.starred ? 'unstar' : 'star'}</button>
              </li>
            `,
            { key: 'id' },
          )}
        </ul>
      `,
      when(
        tickets.error(),
        (error) =>
          html`<p>
            tickets error: ${error.message}
            <button data-testid="retry-tickets" @click=${tickets.reload()}>retry</button>
          </p>`,
        html`<p>loading tickets</p>`,
      ),
    )}
  `,
);
