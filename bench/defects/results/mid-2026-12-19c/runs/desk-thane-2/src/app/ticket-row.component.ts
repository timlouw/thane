import { defineComponent, html } from 'thane';
import { label, open, toggleStar, type Ticket } from './desk.store.js';

export const TicketRow = defineComponent<{ ticket: Ticket }>(
  ({ props }) => html`
    <li>
      <span data-testid="ticket" @click=${open(props.ticket.id)}>${label(props.ticket)}</span>
      <button data-testid="star" @click=${toggleStar(props.ticket.id)}>${props.ticket.starred ? 'unstar' : 'star'}</button>
    </li>
  `,
);
