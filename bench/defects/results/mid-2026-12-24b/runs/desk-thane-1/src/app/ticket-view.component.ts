import { computed, defineComponent, html, onCleanup, repeat, signal, when } from 'thane';
import { fetchMessages, watchReplies, type Message } from '../api.js';
import { all, openTicket, toggleStar } from './desk.store.js';

// Made anew for each ticket that is opened, so nothing of another one is kept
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
      <section data-testid="ticket-view">
        <h2 data-testid="subject">${ticket()?.subject}</h2>
        <button type="button" data-testid="star" @click=${toggleStar(props.id)}>
          ${ticket()?.starred ? 'unstar' : 'star'}
        </button>
        ${when(next(), html`<button type="button" data-testid="next" @click=${openTicket(next()?.id ?? props.id)}>Next</button>`)}
        <div data-testid="messages">
          ${when(
            messages,
            html`
              <ul>
                ${repeat(messages() ?? [], (message) => html`<li data-testid="message">${message.author}: ${message.text}</li>`)}
              </ul>
              <ul>
                ${repeat(replies(), (reply) => html`<li data-testid="message">${reply.author}: ${reply.text}</li>`)}
              </ul>
            `,
            {
              loading: html`<p>loading messages</p>`,
              failed: html`
                <p>messages error: ${messages.error()?.message}</p>
                <button type="button" data-testid="retry-messages" @click=${messages.reload()}>Retry</button>
              `,
            },
          )}
        </div>
      </section>
    `,
    onMount: () => {
      onCleanup(watchReplies(props.id, (reply) => replies([...replies(), reply])));
    },
  };
});
