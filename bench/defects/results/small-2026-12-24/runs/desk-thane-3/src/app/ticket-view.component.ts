import { computed, defineComponent, effect, html, onCleanup, repeat, signal, untrack, when, type ReadonlySignal } from 'thane';
import { fetchMessages, watchReplies, type Message } from '../api.js';
import { base, message, openTicket, shown, toggleStar } from './desk.store.js';

// The Ticket view of one ticket. Its messages and replies belong to the ticket `id` it is given, and it is
// removed (with its feed) when another view is shown.
type Loaded = { id: number; at: number; list: Message[] } | { id: number; at: number; failed: string };

export const TicketView = defineComponent<{ id: ReadonlySignal<number> }>(({ props }) => {
  const attempt = signal(0);
  const messages = computed(async (): Promise<Loaded> => {
    const id = props.id();
    const at = attempt();
    try {
      return { id, at, list: await fetchMessages(id) };
    } catch (error) {
      return { id, at, failed: message(error) };
    }
  });
  // The answer last given, kept while a new one loads; `current` is it only for the ticket and attempt shown now
  const given = signal<Loaded | undefined>(undefined);
  effect(() => {
    const m = messages();
    untrack(() => given(m));
  });
  const current = computed(() => {
    const m = given();
    return m !== undefined && m.id === props.id() && m.at === attempt() ? m : undefined;
  });
  const failure = computed(() => {
    const m = current();
    return m !== undefined && 'failed' in m ? m.failed : undefined;
  });

  const replies = signal<Message[]>([]);
  const rows = computed(() => {
    const m = current();
    return m !== undefined && 'list' in m ? [...m.list, ...replies()] : [];
  });

  // The feed of the replies to the ticket shown: open while it is shown, closed when another is opened
  effect(() => {
    const id = props.id();
    replies([]);
    let open = true;
    const close = watchReplies(id, (reply) => {
      if (open) replies([...untrack(() => replies()), reply]);
    });
    onCleanup(() => {
      open = false;
      close();
    });
  });

  const ticket = computed(() => shown().find((t) => t.id === props.id()));
  const next = computed(() => {
    const list = base() ?? [];
    const at = list.findIndex((t) => t.id === props.id());
    return at >= 0 ? list[at + 1] : undefined;
  });
  const retryMessages = (): void => {
    attempt(attempt() + 1);
  };

  return html`
    <section data-testid="ticket-view">
      ${when(
        ticket(),
        (t) => html`<p>
          <span data-testid="subject">${t.subject}</span>
          <button data-testid="star" @click=${toggleStar(t.id)}>${t.starred ? 'unstar' : 'star'}</button>
        </p>`,
      )}
      <div data-testid="messages">
        ${when(current() === undefined, html`<p>loading messages</p>`)}
        ${when(
          failure(),
          (text) => html`<p>
            messages error: ${text}
            <button data-testid="retry-messages" @click=${retryMessages()}>Retry</button>
          </p>`,
        )}
        <ul>
          ${repeat(rows(), (m) => html`<li data-testid="message">${m.author}: ${m.text}</li>`, { key: 'id' })}
        </ul>
      </div>
      ${when(next(), (t) => html`<button data-testid="next" @click=${openTicket(t.id)}>Next</button>`)}
    </section>
  `;
});
