import { computed, defineComponent, html, onCleanup, repeat, signal, when } from 'thane';
import { fetchMessages, watchReplies, type Message } from '../api.js';
import { all, openTicket, toggleStar } from './tickets.store.js';

/** One opening of one ticket: it is made anew for each, so nothing of another is ever shown */
export const TicketView = defineComponent<{ id: number }>(({ props }) => {
  const ticket = computed(() => all().find((row) => row.id === props.id));
  const next = computed(() => {
    const at = all().findIndex((row) => row.id === props.id);
    return at < 0 ? undefined : all()[at + 1];
  });
  const messages = computed(async () => await fetchMessages(props.id));
  const replies = signal<Message[]>([]);
  const shown = computed(() => [...(messages() ?? []), ...replies()]);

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
                ${repeat(shown(), (message) => html`<li data-testid="message">${message.author}: ${message.text}</li>`)}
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
        ${when(next(), (after) => html`<button data-testid="next" @click=${openTicket(after.id)}>Next</button>`)}
      </section>
    `,
    onMount: () => {
      onCleanup(watchReplies(props.id, (reply) => replies([...replies(), reply])));
    },
  };
});
