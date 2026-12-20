import { defineComponent, html, repeat, when } from 'thane';
import { allMessages, current, messages, nextTicket, openTicket, toggleStar } from './desk.store.js';

export const TicketView = defineComponent(
  () => html`
    <div data-testid="ticket-view">
      <span data-testid="subject">${current()?.subject ?? ''}</span>
      ${when(
        current(),
        (ticket) => html`<button data-testid="star" @click=${() => toggleStar(ticket.id)}>${ticket.starred ? 'unstar' : 'star'}</button>`,
      )}
      ${when(nextTicket(), (ticket) => html`<button data-testid="next" @click=${() => openTicket(ticket.id)}>next</button>`)}
      <div data-testid="messages">
        ${when(
          messages.loading(),
          html`<p>loading messages</p>`,
          when(
            messages,
            html`${repeat(allMessages(), (message) => html`<p data-testid="message">${message.author}: ${message.text}</p>`, { key: 'key' })}`,
            {
              failed: html`<p>messages error: ${messages.error()?.message}</p>
                <button data-testid="retry-messages" @click=${() => messages.reload()}>retry</button>`,
            },
          ),
        )}
      </div>
    </div>
  `,
);
