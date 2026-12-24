import { createEffect, createSignal, For, Match, Show, Switch } from 'solid-js';
import { fetchMessages, watchReplies } from './api.js';
import type { Message, Ticket } from './api.js';
import { StarButton } from './StarButton.js';

type Loaded = { messages: Message[] } | { error: string } | null;

/** One opening of a ticket: it is created anew each time a ticket is opened */
export function TicketView(props: {
  id: number;
  ticket: Ticket | undefined;
  next: Ticket | undefined;
  onStar: (ticket: Ticket) => void;
  onOpen: (ticket: Ticket) => void;
}) {
  const [loaded, setLoaded] = createSignal<Loaded>(null);
  const [replies, setReplies] = createSignal<Message[]>([]);

  const load = (id: number) => {
    fetchMessages(id).then(
      (messages) => setLoaded({ messages }),
      (error: Error) => setLoaded({ error: error.message }),
    );
  };
  const retry = () => {
    setLoaded(null);
    load(props.id);
  };

  createEffect(
    () => props.id,
    (id) => {
      load(id);
      return watchReplies(id, (reply) => setReplies((all) => [...all, reply]));
    },
  );

  const messages = () => {
    const state = loaded();
    return state && 'messages' in state ? [...state.messages, ...replies()] : null;
  };
  const error = () => {
    const state = loaded();
    return state && 'error' in state ? state.error : null;
  };

  return (
    <section data-testid="ticket-view">
      <Show when={props.ticket}>
        {(ticket) => (
          <>
            <h2 data-testid="subject">{ticket().subject}</h2>
            <StarButton starred={ticket().starred} onClick={() => props.onStar(ticket())} />
          </>
        )}
      </Show>
      <div data-testid="messages">
        <Switch fallback={<p>loading messages</p>}>
          <Match when={messages()}>
            {(all) => (
              <ul>
                <For each={all()}>
                  {(message) => <li data-testid="message">{`${message.author}: ${message.text}`}</li>}
                </For>
              </ul>
            )}
          </Match>
          <Match when={error() !== null}>
            <p>messages error: {error()}</p>
            <button data-testid="retry-messages" onClick={retry}>
              retry
            </button>
          </Match>
        </Switch>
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
