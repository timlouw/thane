import { defineComponent, html, repeat, when, type ReadonlySignal } from 'thane';
import { loadTickets, ticketsError, ticketsState, type Ticket } from './desk.store.js';
import { TicketRow } from './ticket-row.component.js';

export const TicketList = defineComponent<{ rows: ReadonlySignal<Ticket[]>; empty: string }>(({ props }) =>
  html`${when(
    ticketsState() === 'ready',
    when(
      props.rows().length === 0,
      html`<p>${props.empty}</p>`,
      html`<ul>${repeat(props.rows(), (t) => TicketRow({ ticket: t }), { key: 'id' })}</ul>`,
    ),
    when(
      ticketsState() === 'error',
      html`<p>tickets error: ${ticketsError()}</p><button data-testid="retry-tickets" @click=${loadTickets()}>retry</button>`,
      html`<p>loading tickets</p>`,
    ),
  )}`,
);
