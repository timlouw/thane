import { defineComponent, html, repeat, when, type ReadonlySignal } from 'thane';
import type { Ticket } from '../api.js';
import { loadFailure, open, retry, tickets, toggleStar } from './desk.store.js';

const label = (ticket: Ticket) => {
  const marks = [ticket.unread ? 'unread' : '', ticket.starred ? 'starred' : ''].filter(Boolean).join(', ');
  return marks ? `${ticket.subject} (${marks})` : ticket.subject;
};

export const TicketList = defineComponent<{ rows: ReadonlySignal<Ticket[]>; none: string }>(
  ({ props }) => html`
    ${when(
      tickets(),
      html`
        <ul>
          ${repeat(
            props.rows(),
            (ticket) => html`
              <li>
                <span data-testid="ticket" @click=${open(ticket)}>${label(ticket)}</span>
                <button data-testid="star" @click=${toggleStar(ticket)}>${ticket.starred ? 'unstar' : 'star'}</button>
              </li>
            `,
            { key: 'id' },
          )}
        </ul>
        ${when(props.rows().length === 0, html`<p>${props.none}</p>`)}
      `,
      when(
        loadFailure() !== undefined,
        html`
          <p>tickets error: ${loadFailure()}</p>
          <button data-testid="retry-tickets" @click=${retry()}>Retry</button>
        `,
        html`<p>loading tickets</p>`,
      ),
    )}
  `,
);
