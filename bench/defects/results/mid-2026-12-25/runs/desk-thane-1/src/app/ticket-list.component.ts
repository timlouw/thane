import { defineComponent, html, when } from 'thane';
import type { Ticket } from '../api.js';
import { loadError, open, retry, tickets, toggleStar } from './desk.store.js';

const label = (ticket: Ticket) => {
  const marks = [ticket.unread ? 'unread' : '', ticket.starred ? 'starred' : ''].filter(Boolean).join(', ');
  return marks ? `${ticket.subject} (${marks})` : ticket.subject;
};

export const TicketRow = defineComponent<{ ticket: Ticket }>(
  ({ props }) => html`
    <div>
      <button data-testid="ticket" @click=${open(props.ticket.id)}>${label(props.ticket)}</button>
      <button data-testid="star" @click=${toggleStar(props.ticket.id)}>${props.ticket.starred ? 'unstar' : 'star'}</button>
    </div>
  `,
);

/** What a list shows while there are no tickets */
export const TicketsStatus = defineComponent(
  () => html`
    <div>
      ${when(tickets() === undefined && loadError() === null, html`<p>loading tickets</p>`)}
      ${when(
        tickets() === undefined && loadError() !== null,
        html`
          <div>
            <p>tickets error: ${loadError()}</p>
            <button data-testid="retry-tickets" @click=${retry()}>Retry</button>
          </div>
        `,
      )}
    </div>
  `,
);
