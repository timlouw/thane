import { computed, defineComponent, html, onCleanup, repeat, signal, when } from 'thane';
import { fetchMessages, watchReplies, type Message } from '../api.js';
import { all, open, toggleStar, type Opening } from './desk.store.js';

/** Made anew for each opening: its messages, replies and feed end with it */
export const TicketView = defineComponent<{ opening: Opening }>(({ props }) => {
  const messages = computed(async () => await fetchMessages(props.opening.id));
  const replies = signal<Message[]>([]);
  const ticket = computed(() => all().find((row) => row.id === props.opening.id));
  const next = computed(() => {
    const index = all().findIndex((row) => row.id === props.opening.id);
    return index < 0 ? undefined : all()[index + 1];
  });

  return {
    template: html`
      <section data-testid="ticket-view">
        <h2 data-testid="subject">${ticket()?.subject ?? ''}</h2>
        <button data-testid="star" @click=${toggleStar(props.opening.id)}>${ticket()?.starred ? 'unstar' : 'star'}</button>
        ${when(next(), (following) => html`<button data-testid="next" @click=${open(following.id)}>next</button>`)}
        <div data-testid="messages">
          ${when(
            messages,
            html`
              <div>
                <ul>
                  ${repeat(
                    messages() ?? [],
                    (message) => html`<li data-testid="message">${message.author}: ${message.text}</li>`,
                    { key: 'id' },
                  )}
                </ul>
                <ul>
                  ${repeat(
                    replies(),
                    (reply) => html`<li data-testid="message">${reply.author}: ${reply.text}</li>`,
                    { key: 'id' },
                  )}
                </ul>
              </div>
            `,
            {
              loading: html`<p>loading messages</p>`,
              failed: html`
                <div>
                  <p>messages error: ${messages.error()?.message}</p>
                  <button data-testid="retry-messages" @click=${messages.reload()}>Retry</button>
                </div>
              `,
            },
          )}
        </div>
      </section>
    `,
    onMount: () => {
      onCleanup(watchReplies(props.opening.id, (reply) => replies([...replies(), reply])));
    },
  };
});
