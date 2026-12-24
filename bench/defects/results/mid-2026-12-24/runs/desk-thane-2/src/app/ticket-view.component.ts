import { computed, defineComponent, html, onCleanup, repeat, signal, when } from 'thane';
import { fetchMessages, watchReplies, type Message } from '../api.js';
import { all, openTicket, toggleStar } from './desk.store.js';

/** One visit of one ticket: another ticket, or the same one again, mounts another of these */
export const TicketView = defineComponent<{ id: number }>(({ props }) => {
  const ticket = computed(() => all().find((row) => row.id === props.id));
  const following = computed(() => {
    const index = all().findIndex((row) => row.id === props.id);
    return index < 0 ? undefined : all()[index + 1];
  });
  const messages = computed(async () => await fetchMessages(props.id));
  const replies = signal<Message[]>([]);

  return {
    template: html`
      <section data-testid="ticket-view">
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
            html`
              <ul>
                ${repeat(
                  [...(messages() ?? []), ...replies()],
                  (message) => html`<li data-testid="message">${message.author}: ${message.text}</li>`,
                )}
              </ul>
            `,
            {
              loading: html`<p>loading messages</p>`,
              failed: html`
                <p>messages error: ${messages.error()?.message}</p>
                <button data-testid="retry-messages" @click=${messages.reload()}>retry</button>
              `,
            },
          )}
        </div>
        ${when(following(), (after) => html`<button data-testid="next" @click=${openTicket(after)}>next</button>`)}
      </section>
    `,
    onMount: () => {
      onCleanup(watchReplies(props.id, (reply) => replies([...replies(), reply])));
    },
  };
});
