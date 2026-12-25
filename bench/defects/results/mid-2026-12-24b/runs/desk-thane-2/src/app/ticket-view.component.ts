import { computed, defineComponent, html, onCleanup, repeat, signal, when } from 'thane';
import { fetchMessages, watchReplies } from '../api.js';
import type { Message } from '../api.js';
import { all, open, toggleStar } from './desk.store.js';

/** One opening of one ticket: mounted anew for each, so nothing of another is here */
export const TicketView = defineComponent<{ id: number }>(({ props }) => {
  const messages = computed(async () => await fetchMessages(props.id));
  const replies = signal<Message[]>([]);
  const ticket = computed(() => all().find((row) => row.id === props.id));
  const next = computed(() => {
    const index = all().findIndex((row) => row.id === props.id);
    return index < 0 ? undefined : all()[index + 1];
  });

  return {
    template: html`
      <div data-testid="ticket-view">
        ${when(
          ticket(),
          (found) => html`
            <div>
              <h2 data-testid="subject">${found.subject}</h2>
              <button data-testid="star" @click=${toggleStar(found)}>${found.starred ? 'unstar' : 'star'}</button>
            </div>
          `,
        )}
        <div data-testid="messages">
          ${when(
            messages,
            (loaded) => html`
              <ul>
                ${repeat(loaded, (message) => html`<li data-testid="message">${message.author}: ${message.text}</li>`, {
                  key: 'id',
                })}
              </ul>
              <ul>
                ${repeat(replies(), (reply) => html`<li data-testid="message">${reply.author}: ${reply.text}</li>`, {
                  key: 'id',
                })}
              </ul>
            `,
            {
              loading: html`<p>loading messages</p>`,
              failed: html`
                <p>messages error: ${messages.error()?.message}</p>
                <button data-testid="retry-messages" @click=${messages.reload()}>Retry</button>
              `,
            },
          )}
        </div>
        ${when(next(), (following) => html`<button data-testid="next" @click=${open(following)}>next</button>`)}
      </div>
    `,
    onMount: () => {
      onCleanup(watchReplies(props.id, (reply) => replies([...replies(), reply])));
    },
  };
});
