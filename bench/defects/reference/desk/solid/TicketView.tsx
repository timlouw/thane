// The Ticket view. The app makes it anew for each ticket opened, so nothing of the one before is kept. Its messages
// are an async memo of the ticket, shown through <Loading> and <Errored>, and its feed is an effect of the ticket:
// the cleanup the effect returns closes the feed, so a feed is open exactly while the view shows its ticket.
import { createEffect, createMemo, createSignal, Errored, For, isPending, Loading, Show } from 'solid-js';
import { type Message, type Ticket, fetchMessages, watchReplies } from './api.js';

const message = (thrown: unknown): string => (thrown instanceof Error ? thrown.message : String(thrown));

export function TicketView(props: {
  id: number;
  ticket: Ticket | undefined;
  next: Ticket | undefined;
  onStar: (ticket: Ticket) => void;
  onOpen: (ticket: Ticket) => void;
}) {
  const messages = createMemo(() => fetchMessages(props.id));
  const [replies, setReplies] = createSignal<Message[]>([]);

  createEffect(
    () => props.id,
    (id) => watchReplies(id, (reply) => setReplies((shown) => [...shown, reply])),
  );

  return (
    <section data-testid="ticket-view">
      <Show when={props.ticket} fallback={<p>no such ticket</p>}>
        {(ticket) => (
          <h2>
            <span data-testid="subject">{ticket().subject}</span>{' '}
            <button data-testid="star" onClick={() => props.onStar(ticket())}>
              {ticket().starred ? 'unstar' : 'star'}
            </button>
          </h2>
        )}
      </Show>
      <div data-testid="messages">
        {/* `on`: after a retry <Errored> keeps the error up until the answer. This shows the fallback meanwhile */}
        <Loading on={isPending(() => messages())} fallback={<p>loading messages</p>}>
          <Errored
            fallback={(error, reset) => (
              <p>
                messages error: {message(error())}{' '}
                <button data-testid="retry-messages" onClick={reset}>
                  retry
                </button>
              </p>
            )}
          >
            <ul>
              <For each={[...messages(), ...replies()]}>
                {(one) => (
                  <li data-testid="message">
                    {one.author}: {one.text}
                  </li>
                )}
              </For>
            </ul>
          </Errored>
        </Loading>
      </div>
      <Show when={props.next}>
        {(next) => (
          <button data-testid="next" onClick={() => props.onOpen(next())}>
            next
          </button>
        )}
      </Show>
    </section>
  );
}
