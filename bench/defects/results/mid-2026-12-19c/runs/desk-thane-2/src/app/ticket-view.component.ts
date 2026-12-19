import { defineComponent, html, repeat, when } from 'thane';
import { current, loadedMessages, messages, nextTicket, open, replies, toggleStar } from './desk.store.js';

export const TicketView = defineComponent(
  () => html`
    <div data-testid="ticket-view">
      ${when(
        current(),
        (t) => html`<span data-testid="subject">${t.subject}</span>
          <button data-testid="star" @click=${toggleStar(t.id)}>${t.starred ? 'unstar' : 'star'}</button>`,
      )}
      <div data-testid="messages">
        ${when(
          loadedMessages(),
          (list) => html`${repeat(list, (m) => html`<p data-testid="message">${m.author}: ${m.text}</p>`, { key: 'id' })}
            ${repeat(replies(), (m) => html`<p data-testid="message">${m.author}: ${m.text}</p>`, { key: 'id' })}`,
          when(
            messages.loading(),
            html`<p>loading messages</p>`,
            html`<p>messages error: ${messages.error()?.message}</p>
              <button data-testid="retry-messages" @click=${messages.reload()}>retry</button>`,
          ),
        )}
      </div>
      ${when(nextTicket(), (n) => html`<button data-testid="next" @click=${open(n.id)}>next</button>`)}
    </div>
  `,
);
