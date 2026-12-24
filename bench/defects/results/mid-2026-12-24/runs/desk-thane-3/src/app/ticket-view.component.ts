import { computed, defineComponent, html, onCleanup, repeat, signal, when } from 'thane';
import { fetchMessages, watchReplies, type Message } from '../api.js';
import { all, openTicket, toggleStar } from './desk.store.js';

/** the view of one opening of a ticket: its messages and its feed live as long as it does */
export const TicketView = defineComponent<{ id: number }>(({ props }) => {
  const ticket = computed(() => all().find((row) => row.id === props.id));
  const next = computed(() => {
    const index = all().findIndex((row) => row.id === props.id);
    return index < 0 ? undefined : all()[index + 1];
  });
  const messages = computed(async () => await fetchMessages(props.id));
  const replies = signal<Message[]>([]);

  return {
    template: html`
      <div data-testid="ticket-view">
        <div>
          <h2 data-testid="subject">${ticket()?.subject}</h2>
          <button data-testid="star" @click=${toggleStar(props.id)}>${ticket()?.starred ? 'unstar' : 'star'}</button>
        </div>
        <div data-testid="messages">
          ${when(
            messages.loading(),
            html`<p>loading messages</p>`,
            when(
              messages,
              html`
                <ul>
                  ${repeat(messages() ?? [], (message) => html`<li data-testid="message">${message.author}: ${message.text}</li>`)}
                  ${repeat(replies(), (reply) => html`<li data-testid="message">${reply.author}: ${reply.text}</li>`)}
                </ul>
              `,
              {
                failed: html`
                  <p>messages error: ${messages.error()?.message}</p>
                  <button data-testid="retry-messages" @click=${messages.reload()}>retry</button>
                `,
              },
            ),
          )}
        </div>
        ${when(next(), html`<button data-testid="next" @click=${openTicket(next()?.id ?? props.id)}>next</button>`)}
      </div>
    `,
    onMount: () => {
      onCleanup(watchReplies(props.id, (reply) => replies([...replies(), reply])));
    },
  };
});
