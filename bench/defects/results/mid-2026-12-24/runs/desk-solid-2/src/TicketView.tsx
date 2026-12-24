import { createSignal, For, onSettled, Show } from 'solid-js';
import { fetchMessages, watchReplies, type Message } from './api.js';
import type { Desk } from './desk';
import { StarButton } from './StarButton';

type Loaded = { status: 'loading' } | { status: 'failed'; error: string } | { status: 'done'; messages: Message[] };

/** One opening of one ticket: a new one is made for each, so nothing carries over */
export function TicketView(props: { id: number; desk: Desk; onOpen: (id: number) => void }) {
  const [loaded, setLoaded] = createSignal<Loaded>({ status: 'loading' });
  const [replies, setReplies] = createSignal<Message[]>([]);

  const load = (id: number) => {
    fetchMessages(id).then(
      (messages) => setLoaded({ status: 'done', messages }),
      (error: unknown) =>
        setLoaded({ status: 'failed', error: error instanceof Error ? error.message : String(error) }),
    );
  };

  onSettled(() => {
    const id = props.id;
    load(id);
    return watchReplies(id, (reply) => setReplies((all) => [...all, reply]));
  });

  const ticket = () => props.desk.tickets().find((t) => t.id === props.id);
  const next = () => {
    const all = props.desk.tickets();
    const at = all.findIndex((t) => t.id === props.id);
    return at < 0 ? undefined : all[at + 1];
  };
  const messages = () => {
    const state = loaded();
    return state.status === 'done' ? [...state.messages, ...replies()] : [];
  };
  const failure = () => {
    const state = loaded();
    return state.status === 'failed' ? state.error : null;
  };

  return (
    <section data-testid="ticket-view">
      <Show when={ticket()}>
        {(t) => (
          <header>
            <h2 data-testid="subject">{t().subject}</h2>
            <StarButton starred={t().starred} onClick={() => props.desk.toggleStar(props.id)} />
          </header>
        )}
      </Show>
      <div data-testid="messages">
        <Show when={loaded().status === 'loading'}>
          <p>loading messages</p>
        </Show>
        <Show when={failure() !== null}>
          <p>{`messages error: ${failure()}`}</p>
          <button
            data-testid="retry-messages"
            onClick={() => {
              setLoaded({ status: 'loading' });
              load(props.id);
            }}
          >
            retry
          </button>
        </Show>
        <For each={messages()}>
          {(message) => <p data-testid="message">{`${message.author}: ${message.text}`}</p>}
        </For>
      </div>
      <Show when={next()}>
        {(n) => (
          <button data-testid="next" onClick={() => props.onOpen(n().id)}>
            next
          </button>
        )}
      </Show>
    </section>
  );
}
