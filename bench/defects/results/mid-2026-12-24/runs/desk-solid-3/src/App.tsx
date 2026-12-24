import { createMemo, createSignal, onSettled, Show } from "solid-js";
import { createDesk } from "./desk";
import { TicketList } from "./TicketList";
import { TicketView } from "./TicketView";

type View = { name: "inbox" } | { name: "starred" } | { name: "ticket"; id: number };

export default function App() {
  const desk = createDesk();
  const [view, setView] = createSignal<View>({ name: "inbox" });
  const [filter, setFilter] = createSignal("");

  onSettled(() => desk.start());

  const unreadCount = createMemo(() => desk.tickets()?.filter((t) => t.unread).length ?? 0);
  const starredCount = createMemo(() => desk.tickets()?.filter((t) => t.starred).length ?? 0);
  // a new object for each opening, so that the keyed view below starts again
  const opening = createMemo(() => {
    const current = view();
    return current.name === "ticket" ? current : null;
  });

  function open(id: number) {
    desk.read(id);
    setView({ name: "ticket", id });
  }

  return (
    <main>
      <header>
        <span data-testid="unread-count">{unreadCount()} unread</span>{" "}
        <span data-testid="starred-count">{starredCount()} starred</span>
        <button data-testid="tab-inbox" onClick={() => setView({ name: "inbox" })}>
          Inbox
        </button>
        <button data-testid="tab-starred" onClick={() => setView({ name: "starred" })}>
          Starred
        </button>
        <button data-testid="refresh" onClick={() => desk.refresh()}>
          refresh
        </button>
        <p data-testid="notice">{desk.notice()}</p>
      </header>
      <Show when={view().name === "inbox"}>
        <section data-testid="inbox">
          <input data-testid="filter" value={filter()} onInput={(e) => setFilter(e.currentTarget.value)} />
          <TicketList
            desk={desk}
            include={(t) => t.subject.toLowerCase().includes(filter().toLowerCase())}
            empty="no tickets"
            onOpen={open}
          />
        </section>
      </Show>
      <Show when={view().name === "starred"}>
        <section data-testid="starred">
          <TicketList desk={desk} include={(t) => t.starred} empty="no starred tickets" onOpen={open} />
        </section>
      </Show>
      <Show when={opening()} keyed>
        {(current) => <TicketView id={current.id} desk={desk} onOpen={open} />}
      </Show>
    </main>
  );
}
