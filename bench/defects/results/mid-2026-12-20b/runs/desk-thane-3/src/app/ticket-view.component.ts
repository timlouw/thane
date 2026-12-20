import { computed, defineComponent, effect, html, onCleanup, repeat, signal, untrack, when } from 'thane';
import { fetchMessages, watchReplies } from '../api.js';
import type { Message } from '../api.js';
import { next, open, openId, shown, toggleStar } from './desk.store.js';

export const TicketView = defineComponent(() => {
  const messages = computed(async () => fetchMessages(openId()));
  const replies = signal<Message[]>([]);
  effect(() => {
    const id = openId();
    replies([]);
    const close = watchReplies(id, (reply) => {
      if (id === openId()) replies([...untrack(replies), reply]);
    });
    onCleanup(close);
  });
  const ticket = computed(() => shown().find((row) => row.id === openId()));
  const lines = computed(() =>
    [...(messages() ?? []), ...replies()].map((message, index) => ({ n: index, line: `${message.author}: ${message.text}` })),
  );
  const ready = html`
    ${repeat(lines(), (item) => html`<p data-testid="message">${item.line}</p>`, { key: 'n' })}
  `;
  return html`
    <div data-testid="ticket-view">
      ${when(
        ticket(),
        (found) => html`
          <h2 data-testid="subject">${found.subject}</h2>
          <button data-testid="star" @click=${toggleStar(found)}>${found.starred ? 'unstar' : 'star'}</button>
        `,
      )}
      ${when(next(), (following) => html`<button data-testid="next" @click=${open(following.id)}>next</button>`)}
      <div data-testid="messages">
        ${when(
          messages.error(),
          (error) => html`
            <p>messages error: ${error.message}</p>
            <button data-testid="retry-messages" @click=${messages.reload()}>retry</button>
          `,
          when(messages.loading(), html`<p>loading messages</p>`, ready),
        )}
      </div>
    </div>
  `;
});
