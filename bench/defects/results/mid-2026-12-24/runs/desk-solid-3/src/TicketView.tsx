import { createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { fetchMessages, watchReplies, type Message } from "./api.js";
import type { Desk } from "./desk";
import { StarButton } from "./StarButton";

type Loaded = { state: "loading" } | { state: "ready"; list: Message[] } | { state: "error"; message: string };

/** One opening of a ticket: it is made anew for each, so nothing of another opening can show in it. */
export function TicketView(props: { id: number; desk: Desk; onOpen: (id: number) => void }) {
  const [loaded, setLoaded] = createSignal<Loaded>({ state: "loading" });
  const [replies, setReplies] = createSignal<Message[]>([]);

  const ticket = createMemo(() => props.desk.tickets()?.find((t) => t.id === props.id));
  const nextId = createMemo(() => {
    const list = props.desk.tickets() ?? [];
    const at = list.findIndex((t) => t.id === props.id);
    return at < 0 ? undefined : list[at + 1]?.id;
  });
  const messages = createMemo(() => {
    const current = loaded();
    return current.state === "ready" ? [...current.list, ...replies()] : [];
  });
  const error = createMemo(() => {
    const current = loaded();
    return current.state === "error" ? current.message : null;
  });

  function loadMessages(id: number) {
    setLoaded({ state: "loading" });
    fetchMessages(id).then(
      (list) => setLoaded({ state: "ready", list }),
      (reason: unknown) =>
        setLoaded({ state: "error", message: reason instanceof Error ? reason.message : String(reason) }),
    );
  }

  onSettled(() => {
    const id = props.id;
    loadMessages(id);
    return watchReplies(id, (reply) => setReplies((all) => [...all, reply]));
  });

  return (
    <section data-testid="ticket-view">
      <Show when={ticket()}>
        {(t) => (
          <div>
            <h2 data-testid="subject">{t().subject}</h2>
            <StarButton starred={t().starred} onClick={() => props.desk.toggleStar(props.id)} />
          </div>
        )}
      </Show>
      <div data-testid="messages">
        <Show when={loaded().state === "loading"}>
          <p>loading messages</p>
        </Show>
        <Show when={error() !== null}>
          <p>messages error: {error()}</p>
          <button data-testid="retry-messages" onClick={() => loadMessages(props.id)}>
            retry
          </button>
        </Show>
        <For each={messages()}>
          {(message) => (
            <p data-testid="message">
              {message.author}: {message.text}
            </p>
          )}
        </For>
      </div>
      <Show when={nextId() !== undefined}>
        <button data-testid="next" onClick={() => props.onOpen(nextId()!)}>
          next
        </button>
      </Show>
    </section>
  );
}
