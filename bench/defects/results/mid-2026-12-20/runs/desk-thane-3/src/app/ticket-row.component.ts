import { defineComponent, html } from 'thane';
import { openTicket, toggleStar } from './desk.store.js';
import type { Ticket } from '../api.js';

export const TicketRow = defineComponent<{ ticket: Ticket }>(
  ({ props }) => html`
    <div class="row">
      <span data-testid="ticket" @click=${() => openTicket(props.ticket.id)}
        >${props.ticket.subject}${props.ticket.unread ? (props.ticket.starred ? ' (unread, starred)' : ' (unread)') : props.ticket.starred ? ' (starred)' : ''}</span
      >
      <button data-testid="star" @click=${() => toggleStar(props.ticket.id)}>${props.ticket.starred ? 'unstar' : 'star'}</button>
    </div>
  `,
);
