import { defineComponent, html, repeat, when, type ReadonlySignal } from 'thane';
import type { Ticket } from '../api.js';
import { showTicket, toggleStar, tickets } from './desk.store.js';

const marks = (ticket: Ticket): string => {
  const list: string[] = [];
  if (ticket.unread) list.push('unread');
  if (ticket.starred) list.push('starred');
  return list.length > 0 ? ` (${list.join(', ')})` : '';
};

export const TicketList = defineComponent<{ rows: ReadonlySignal<Ticket[]>; empty: string }>(({ props }) => html`
  ${when(
    tickets,
    (_loaded) => html`
      ${when(props.rows().length === 0, html`<p>${props.empty}</p>`)}
      <ul>
        ${repeat(
          props.rows(),
          (ticket) => html`
            <li>
              <span data-testid="ticket" @click=${showTicket(ticket.id)}>${ticket.subject}${marks(ticket)}</span>
              <button data-testid="star" @click=${toggleStar(ticket.id)}>${ticket.starred ? 'unstar' : 'star'}</button>
            </li>
          `,
          { key: 'id' },
        )}
      </ul>
    `,
    {
      loading: html`<p>loading tickets</p>`,
      failed: html`<p>tickets error: ${tickets.error()?.message ?? ''}</p>
        <button data-testid="retry-tickets" @click=${tickets.reload()}>Retry</button>`,
    },
  )}
`);
