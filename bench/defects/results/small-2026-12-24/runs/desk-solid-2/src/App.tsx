import { createSignal, For, Match, Show, Switch, onSettled } from "solid-js";
import { fetchMessages, fetchTickets, markRead, setStarred, watchReplies } from "./api.js";
import type { Message, Ticket } from "./api.js";

type Field = "starred" | "unread";

/** A user's choice for one field of one ticket, from the click until the save has answered */
type Click = { id: number; value: boolean; state: "pending" | "ok" | "declined" };

/**
 * The choices held for one field. While a hold exists, the page shows the latest choice that was not declined.
 * The hold ends when no save is pending and a tickets read asked after the last accepted save has landed.
 */
type Hold = { clicks: Click[]; need: number | null };

type Messages = { kind: "loading" } | { kind: "error"; message: string } | { kind: "ok"; list: Message[] };

type Model = {
  view: "inbox" | "starred" | "ticket";
  loaded: boolean;
  error: string | null;
  tickets: Ticket[];
  holds: Record<string, Hold>;
  notice: string;
  open: number | null;
  messages: Messages;
  replies: Message[];
};

const initial: Model = {
  view: "inbox",
  loaded: false,
  error: null,
  tickets: [],
  holds: {},
  notice: "",
  open: null,
  messages: { kind: "loading" },
  replies: [],
};

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));
const holdKey = (id: number, field: Field): string => `${id}:${field}`;

function valueOf(m: Model, id: number, field: Field, server: boolean): boolean {
  const hold = m.holds[holdKey(id, field)];
  if (!hold) return server;
  const live = hold.clicks.filter((c) => c.state !== "declined");
  return live.length > 0 ? live[live.length - 1].value : server;
}

function shown(m: Model, t: Ticket): Ticket {
  return {
    ...t,
    starred: valueOf(m, t.id, "starred", t.starred),
    unread: valueOf(m, t.id, "unread", t.unread),
  };
}

const displayed = (m: Model): Ticket[] => m.tickets.map((t) => shown(m, t));

function withHold(m: Model, key: string, hold: Hold | null): Model {
  const holds = { ...m.holds };
  if (hold) holds[key] = hold;
  else delete holds[key];
  return { ...m, holds };
}

function label(t: Ticket): string {
  const marks: string[] = [];
  if (t.unread) marks.push("unread");
  if (t.starred) marks.push("starred");
  return marks.length > 0 ? `${t.subject} (${marks.join(", ")})` : t.subject;
}

function nextExists(m: Model): boolean {
  const i = m.tickets.findIndex((t) => t.id === m.open);
  return i >= 0 && i < m.tickets.length - 1;
}

export default function App() {
  // The latest model, written only from event handlers and request callbacks; `snap` is what the page reads.
  let m: Model = initial;
  const [snap, setSnap] = createSignal<Model>(m);
  const [query, setQuery] = createSignal("");

  let reads = 0; // sequence numbers handed to tickets reads
  let applied = 0; // sequence number of the tickets answer on the page
  let clicks = 0;
  let messageToken = 0;
  let closeFeed: (() => void) | null = null;

  function put(next: Model): void {
    m = next;
    setSnap(next);
  }

  function readTickets(): number {
    const seq = ++reads;
    put({ ...m, error: null });
    fetchTickets().then(
      (list) => {
        if (seq <= applied) return;
        applied = seq;
        const holds = { ...m.holds };
        for (const key of Object.keys(holds)) {
          const hold = holds[key];
          const busy = hold.clicks.some((c) => c.state === "pending");
          if (!busy && hold.need !== null && seq >= hold.need) delete holds[key];
        }
        put({ ...m, loaded: true, error: null, tickets: list, holds });
      },
      (err: unknown) => {
        if (m.loaded) put({ ...m, notice: `could not refresh: ${errorText(err)}` });
        else put({ ...m, error: errorText(err) });
      },
    );
    return seq;
  }

  function save(id: number, field: Field, value: boolean): void {
    const key = holdKey(id, field);
    const click: Click = { id: ++clicks, value, state: "pending" };
    const prev: Hold = m.holds[key] ?? { clicks: [], need: null };
    put(withHold(m, key, { ...prev, clicks: [...prev.clicks, click] }));
    const request = field === "starred" ? setStarred(id, value) : markRead(id);
    request.then(
      () => {
        const seq = readTickets();
        const hold = m.holds[key];
        const clicksNow = hold.clicks.map((c) => (c.id === click.id ? { ...c, state: "ok" as const } : c));
        put(withHold(m, key, { clicks: clicksNow, need: seq }));
      },
      (err: unknown) => {
        const hold = m.holds[key];
        const clicksNow = hold.clicks.map((c) => (c.id === click.id ? { ...c, state: "declined" as const } : c));
        const busy = clicksNow.some((c) => c.state === "pending");
        const next = !busy && hold.need === null ? withHold(m, key, null) : withHold(m, key, { clicks: clicksNow, need: hold.need });
        const what = field === "starred" ? "could not save star" : "could not mark read";
        put({ ...next, notice: `${what}: ${errorText(err)}` });
      },
    );
  }

  function toggleStar(id: number): void {
    const t = m.tickets.find((x) => x.id === id);
    if (!t) return;
    const now = shown(m, t).starred;
    put({ ...m, notice: "" });
    save(id, "starred", !now);
  }

  function loadMessages(id: number): void {
    const token = ++messageToken;
    put({ ...m, messages: { kind: "loading" } });
    const current = () => token === messageToken && m.open === id;
    fetchMessages(id).then(
      (list) => {
        if (current()) put({ ...m, messages: { kind: "ok", list } });
      },
      (err: unknown) => {
        if (current()) put({ ...m, messages: { kind: "error", message: errorText(err) } });
      },
    );
  }

  function openTicket(id: number): void {
    if (closeFeed) closeFeed();
    closeFeed = null;
    const t = m.tickets.find((x) => x.id === id);
    if (!t) return;
    put({ ...m, view: "ticket", open: id, replies: [] });
    if (shown(m, t).unread) save(id, "unread", false);
    loadMessages(id);
    closeFeed = watchReplies(id, (reply) => {
      if (m.open === id) put({ ...m, replies: [...m.replies, reply] });
    });
  }

  function openNext(): void {
    const i = m.tickets.findIndex((t) => t.id === m.open);
    const next = m.tickets[i + 1];
    if (i >= 0 && next) openTicket(next.id);
  }

  function showView(view: "inbox" | "starred"): void {
    if (closeFeed) closeFeed();
    closeFeed = null;
    put({ ...m, view, open: null, replies: [] });
  }

  function refresh(): void {
    put({ ...m, notice: "" });
    readTickets();
  }

  function retryMessages(): void {
    if (m.open !== null) loadMessages(m.open);
  }

  onSettled(() => {
    readTickets();
  });

  const counts = () => {
    const all = displayed(snap());
    return { unread: all.filter((t) => t.unread).length, starred: all.filter((t) => t.starred).length };
  };
  const inboxRows = () => {
    const q = query().toLowerCase();
    return displayed(snap()).filter((t) => t.subject.toLowerCase().includes(q));
  };
  const starredRows = () => displayed(snap()).filter((t) => t.starred);
  const current = (): Ticket | null => {
    const s = snap();
    if (s.open === null) return null;
    return displayed(s).find((t) => t.id === s.open) ?? null;
  };
  const hasNext = () => nextExists(snap());

  const status = () => {
    const s = snap();
    if (s.error === null) return <p>loading tickets</p>;
    return (
      <>
        <p>{`tickets error: ${s.error}`}</p>
        <button type="button" data-testid="retry-tickets" onClick={() => readTickets()}>
          retry
        </button>
      </>
    );
  };

  const row = (t: Ticket) => (
    <li>
      <button type="button" data-testid="ticket" onClick={() => openTicket(t.id)}>
        {label(t)}
      </button>
      <button type="button" data-testid="star" onClick={() => toggleStar(t.id)}>
        {t.starred ? "unstar" : "star"}
      </button>
    </li>
  );

  const messages = () => {
    const s = snap();
    const state = s.messages;
    if (state.kind === "loading") return <p>loading messages</p>;
    if (state.kind === "error") {
      return (
        <>
          <p>{`messages error: ${state.message}`}</p>
          <button type="button" data-testid="retry-messages" onClick={retryMessages}>
            retry
          </button>
        </>
      );
    }
    return (
      <For each={[...state.list, ...s.replies]}>
        {(msg) => <p data-testid="message">{`${msg.author}: ${msg.text}`}</p>}
      </For>
    );
  };

  return (
    <main>
      <header>
        <p data-testid="unread-count">{`${counts().unread} unread`}</p>
        <p data-testid="starred-count">{`${counts().starred} starred`}</p>
        <nav>
          <button type="button" data-testid="tab-inbox" onClick={() => showView("inbox")}>
            Inbox
          </button>
          <button type="button" data-testid="tab-starred" onClick={() => showView("starred")}>
            Starred
          </button>
          <button type="button" data-testid="refresh" onClick={refresh}>
            Refresh
          </button>
        </nav>
        <p data-testid="notice">{snap().notice}</p>
      </header>
      <Switch>
        <Match when={snap().view === "inbox"}>
          <section data-testid="inbox">
            <input
              type="text"
              data-testid="filter"
              value={query()}
              onInput={(e) => setQuery(e.currentTarget.value)}
            />
            <Show when={!snap().loaded}>{status()}</Show>
            <Show when={snap().loaded}>
              <Show when={inboxRows().length > 0} fallback={<p>no tickets</p>}>
                <ul>
                  <For each={inboxRows()}>{(t) => row(t)}</For>
                </ul>
              </Show>
            </Show>
          </section>
        </Match>
        <Match when={snap().view === "starred"}>
          <section data-testid="starred">
            <Show when={!snap().loaded}>{status()}</Show>
            <Show when={snap().loaded}>
              <Show when={starredRows().length > 0} fallback={<p>no starred tickets</p>}>
                <ul>
                  <For each={starredRows()}>{(t) => row(t)}</For>
                </ul>
              </Show>
            </Show>
          </section>
        </Match>
        <Match when={snap().view === "ticket"}>
          <section data-testid="ticket-view">
            <h2 data-testid="subject">{current()?.subject ?? ""}</h2>
            <button
              type="button"
              data-testid="star"
              onClick={() => {
                const c = current();
                if (c) toggleStar(c.id);
              }}
            >
              {current()?.starred ? "unstar" : "star"}
            </button>
            <div data-testid="messages">{messages()}</div>
            <Show when={hasNext()}>
              <button type="button" data-testid="next" onClick={openNext}>
                next
              </button>
            </Show>
          </section>
        </Match>
      </Switch>
    </main>
  );
}
