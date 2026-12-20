import { defineComponent, html } from 'thane';
import type { Ticket } from '../api.js';
import { label, open, star } from './desk.store.js';

export const TicketRow = defineComponent<{ ticket: Ticket }>(
  ({ props }) => html`
    <div>
      <span data-testid="ticket" @click=${open(props.ticket.id)}>${props.ticket.subject}${label(props.ticket)}</span>
      <button data-testid="star" @click=${star(props.ticket)}>${props.ticket.starred ? 'unstar' : 'star'}</button>
    </div>
  `,
);
