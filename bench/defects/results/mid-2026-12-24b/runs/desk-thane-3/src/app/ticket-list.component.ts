import { defineComponent, html, repeat, when, type ReadonlySignal } from 'thane';
import type { Ticket } from '../api.js';
import { label, openTicket, toggleStar } from './desk.store.js';

export const TicketList = defineComponent<{ rows: ReadonlySignal<Ticket[]>; none: string }>(
  ({ props }) => html`
    <div>
      ${when(
        props.rows().length === 0,
        html`<p>${props.none}</p>`,
        html`
          <ul>
            ${repeat(
              props.rows(),
              (ticket) => html`
                <li>
                  <button data-testid="ticket" @click=${openTicket(ticket.id)}>${label(ticket)}</button>
                  <button data-testid="star" @click=${toggleStar(ticket.id)}>${ticket.starred ? 'unstar' : 'star'}</button>
                </li>
              `,
              { key: 'id' },
            )}
          </ul>
        `,
      )}
    </div>
  `,
);
