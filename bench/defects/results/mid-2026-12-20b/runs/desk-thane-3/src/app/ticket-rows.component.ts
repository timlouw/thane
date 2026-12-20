import { defineComponent, html, repeat, when, type ReadonlySignal } from 'thane';
import { open, tickets, toggleStar, type Ticket } from './desk.store.js';

export const TicketRows = defineComponent<{ rows: ReadonlySignal<Ticket[]>; none: string }>(({ props }) => {
  return html`
    ${when(
      tickets,
      html`
        <ul>
          ${repeat(
            props.rows(),
            (row) => html`
              <li>
                <span data-testid="ticket" @click=${open(row.id)}
                  >${row.subject}${row.unread && row.starred ? ' (unread, starred)' : row.unread ? ' (unread)' : row.starred ? ' (starred)' : ''}</span
                >
                <button data-testid="star" @click=${toggleStar(row)}>${row.starred ? 'unstar' : 'star'}</button>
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
  `;
});
