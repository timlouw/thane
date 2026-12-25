import { computed, defineComponent, html, onCleanup, repeat, signal, when } from 'thane';
import { fetchMessages, watchReplies, type Message } from '../api.js';
import { all, openTicket, toggleStar } from './desk.store.js';

// Mounted anew for each ticket that is opened, so nothing of one ticket reaches another
export const TicketView = defineComponent<{ id: number }>(({ props }) => {
  const messages = computed(async () => await fetchMessages(props.id));
  const replies = signal<Message[]>([]);
  const ticket = computed(() => all().find((t) => t.id === props.id));
  const following = computed(() => {
    const index = all().findIndex((t) => t.id === props.id);
    return index < 0 ? undefined : all()[index + 1];
  });

  return {
    template: html`
      <section data-testid="ticket-view">
        ${when(
          ticket(),
          (found) => html`
            <div>
              <h2 data-testid="subject">${found.subject}</h2>
              <button data-testid="star" @click=${toggleStar(props.id)}>${found.starred ? 'unstar' : 'star'}</button>
            </div>
          `,
        )}
        <div data-testid="messages">
          ${when(
            messages,
            html`
              <ul>
                ${repeat(
                  messages() ?? [],
                  (message) => html`<li data-testid="message">${message.author}: ${message.text}</li>`,
                  { key: 'id' },
                )}
                ${repeat(
                  replies(),
                  (reply) => html`<li data-testid="message">${reply.author}: ${reply.text}</li>`,
                  { key: 'id' },
                )}
              </ul>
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
        ${when(following(), (next) => html`<button data-testid="next" @click=${openTicket(next.id)}>Next</button>`)}
      </section>
    `,
    onMount: () => {
      onCleanup(watchReplies(props.id, (reply) => replies([...replies(), reply])));
    },
  };
});
