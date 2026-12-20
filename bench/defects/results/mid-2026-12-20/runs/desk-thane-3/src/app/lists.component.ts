import { defineComponent, html, repeat, when } from 'thane';
import { filter, filtered, starredTickets, tickets } from './desk.store.js';
import { TicketRow } from './ticket-row.component.js';

export const Inbox = defineComponent(
  () => html`
    <div data-testid="inbox">
      <input data-testid="filter" bind:value=${filter} />
      ${when(
        tickets,
        html`
          ${repeat(filtered(), (ticket) => TicketRow({ ticket }), { key: 'id' })}
          ${when(filtered().length === 0, html`<p>no tickets</p>`)}
        `,
        {
          loading: html`<p>loading tickets</p>`,
          failed: html`<p>tickets error: ${tickets.error()?.message}</p>
            <button data-testid="retry-tickets" @click=${() => tickets.reload()}>retry</button>`,
        },
      )}
    </div>
  `,
);

export const Starred = defineComponent(
  () => html`
    <div data-testid="starred">
      ${when(
        tickets,
        html`
          ${repeat(starredTickets(), (ticket) => TicketRow({ ticket }), { key: 'id' })}
          ${when(starredTickets().length === 0, html`<p>no starred tickets</p>`)}
        `,
        {
          loading: html`<p>loading tickets</p>`,
          failed: html`<p>tickets error: ${tickets.error()?.message}</p>
            <button data-testid="retry-tickets" @click=${() => tickets.reload()}>retry</button>`,
        },
      )}
    </div>
  `,
);
