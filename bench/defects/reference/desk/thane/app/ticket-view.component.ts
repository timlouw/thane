// The Ticket view: the ticket that is open, its messages and the replies that arrive while it shows. The messages
// are an async computed of the open ticket, so opening another starts a new run and the answer of the one before is
// dropped. The feed is an effect of the open ticket: onCleanup() closes it before the effect's next run and when the
// view goes, so a feed is open exactly while the view shows its ticket.
import { computed, defineComponent, effect, html, onCleanup, repeat, signal, when, type ReadonlySignal } from 'thane';
import { type Message, fetchMessages, watchReplies } from '../api.js';
import { next, open, opened, star } from './desk.store.js';

export const TicketView = defineComponent<{ id: ReadonlySignal<number | undefined> }>(({ props }) => {
  const messages = computed(async () => {
    const id = props.id();
    return id === undefined ? [] : fetchMessages(id);
  });
  const replies = signal<Message[]>([]);

  effect(() => {
    const id = props.id();
    replies([]);
    if (id === undefined) return;
    const stop = watchReplies(id, (reply) => replies([...replies(), reply]));
    onCleanup(stop);
  });

  return html`
    <section data-testid="ticket-view">
      ${when(
        opened(),
        (ticket) => html`
          <h2>
            <span data-testid="subject">${ticket.subject}</span>
            <button data-testid="star" @click=${star(ticket)}>${ticket.starred ? 'unstar' : 'star'}</button>
          </h2>
        `,
      )}
      <div data-testid="messages">
        ${when(
          messages.loading(),
          html`<p>loading messages</p>`,
          when(
            messages,
            (loaded) => html`
              <ul>
                ${repeat(
                  [...loaded, ...replies()],
                  (message) => html`<li data-testid="message">${message.author}: ${message.text}</li>`,
                )}
              </ul>
            `,
            {
              failed: html`<p>
                messages error: ${messages.error()?.message}
                <button data-testid="retry-messages" @click=${messages.reload()}>retry</button>
              </p>`,
            },
          ),
        )}
      </div>
      ${when(next(), (ticket) => html`<button data-testid="next" @click=${open(ticket)}>next</button>`)}
    </section>
  `;
});
