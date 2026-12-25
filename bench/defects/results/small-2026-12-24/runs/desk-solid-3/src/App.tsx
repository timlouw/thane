import { createMemo, createSignal, For, Match, onSettled, Show, Switch } from 'solid-js';
import { fetchMessages, fetchTickets, markRead, setStarred, watchReplies } from './api.js';
import type { Message, Ticket } from './api.js';

type Field = 'starred' | 'unread';
type View = 'inbox' | 'starred' | 'ticket';
/** the user's latest choice for one field of one ticket, kept until the server has taken it in */
type Choice = { value: boolean; seq: number; accepted: boolean; acceptedAt: number; refreshed: boolean };
type Session = { id: number; token: number; loaded: boolean; error?: string; messages: Message[]; replies: Message[] };

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const keyOf = (id: number, field: Field): string => `${id}:${field}`;
const label = (t: Ticket): string => {
  const marks = [...(t.unread ? ['unread'] : []), ...(t.starred ? ['starred'] : [])];
  return marks.length > 0 ? `${t.subject} (${marks.join(', ')})` : t.subject;
};

export default function App() {
  // Answers come back in any order, so the bookkeeping lives in plain variables that are read and written
  // directly; `rev` is bumped after every change so that the page renders again.
  let server: Ticket[] | undefined; // the last answer of fetchTickets that was applied
  let lastApplied = 0; // number of that answer's request
  let issued = 0; // number of fetchTickets requests made
  let seq = 0;
  let tokens = 0;
  let closeFeed: (() => void) | undefined;
  const choices: Record<string, Choice> = {};
  const pending: Record<string, number> = {};

  const [rev, setRev] = createSignal(0);
  const changed = () => setRev((r) => r + 1);
  const [loadError, setLoadError] = createSignal<string | undefined>(undefined);
  const [notice, setNotice] = createSignal('');
  const [view, setView] = createSignal<View>('inbox');
  const [filter, setFilter] = createSignal('');
  const [session, setSession] = createSignal<Session | undefined>(undefined);

  /** what the page shows for one field: the user's choice while one stands, else the server's answer */
  const current = (id: number, field: Field): boolean | undefined => {
    const c = choices[keyOf(id, field)];
    if (c) return c.value;
    return server?.find((t) => t.id === id)?.[field];
  };

  const shown = createMemo((): Ticket[] => {
    rev();
    return (server ?? []).map((t) => ({
      ...t,
      unread: current(t.id, 'unread') ?? t.unread,
      starred: current(t.id, 'starred') ?? t.starred,
    }));
  });
  const loaded = () => {
    rev();
    return server !== undefined;
  };
  const unreadCount = () => shown().filter((t) => t.unread).length;
  const starredCount = () => shown().filter((t) => t.starred).length;
  const inboxRows = () => {
    const q = filter().toLowerCase();
    return shown().filter((t) => t.subject.toLowerCase().includes(q));
  };
  const starredRows = () => shown().filter((t) => t.starred);

  /** drops the choices the server has taken in: accepted, refreshed by a read issued after that, nothing pending */
  const settle = () => {
    for (const k of Object.keys(choices)) {
      const c = choices[k]!;
      if (c.accepted && c.refreshed && (pending[k] ?? 0) === 0) delete choices[k];
    }
  };

  const applyTickets = (n: number, list: Ticket[]) => {
    if (n < lastApplied) return;
    lastApplied = n;
    server = list;
    setLoadError(undefined);
    for (const c of Object.values(choices)) {
      if (c.accepted && c.acceptedAt < n) c.refreshed = true;
    }
    settle();
    changed();
  };

  const loadTickets = () => {
    const n = ++issued;
    fetchTickets().then(
      (list) => applyTickets(n, list),
      (e: unknown) => {
        if (n < lastApplied) return;
        if (server === undefined) setLoadError(errorText(e));
        else setNotice(`could not refresh: ${errorText(e)}`);
      },
    );
  };

  /** shows the new value at once, saves it, and reads the tickets again when the server takes it */
  const save = (id: number, field: Field, value: boolean) => {
    const k = keyOf(id, field);
    const mine = ++seq;
    choices[k] = { value, seq: mine, accepted: false, acceptedAt: 0, refreshed: false };
    pending[k] = (pending[k] ?? 0) + 1;
    changed();
    const request: Promise<unknown> = field === 'starred' ? setStarred(id, value) : markRead(id);
    request.then(
      () => {
        pending[k] = (pending[k] ?? 1) - 1;
        const c = choices[k];
        if (c && c.seq === mine) {
          c.accepted = true;
          c.acceptedAt = issued;
        }
        loadTickets();
        settle();
        changed();
      },
      (e: unknown) => {
        pending[k] = (pending[k] ?? 1) - 1;
        const c = choices[k];
        if (c && c.seq === mine) delete choices[k];
        setNotice(`could not ${field === 'starred' ? 'save star' : 'mark read'}: ${errorText(e)}`);
        settle();
        changed();
      },
    );
  };

  const toggleStar = (id: number) => {
    setNotice('');
    const cur = current(id, 'starred');
    if (cur !== undefined) save(id, 'starred', !cur);
  };

  const stopFeed = () => {
    closeFeed?.();
    closeFeed = undefined;
  };

  const loadMessages = (token: number, id: number) => {
    setSession((s) => (s && s.token === token ? { ...s, loaded: false, error: undefined } : s));
    fetchMessages(id).then(
      (list) => setSession((s) => (s && s.token === token ? { ...s, loaded: true, messages: list } : s)),
      (e: unknown) => setSession((s) => (s && s.token === token ? { ...s, error: errorText(e) } : s)),
    );
  };

  const openTicket = (id: number) => {
    if (current(id, 'unread') === true) save(id, 'unread', false);
    stopFeed();
    const token = ++tokens;
    setSession({ id, token, loaded: false, messages: [], replies: [] });
    setView('ticket');
    loadMessages(token, id);
    closeFeed = watchReplies(id, (reply) =>
      setSession((s) => (s && s.token === token ? { ...s, replies: [...s.replies, reply] } : s)),
    );
  };

  const showTab = (v: 'inbox' | 'starred') => {
    stopFeed();
    setSession(undefined);
    setView(v);
  };

  const refresh = () => {
    setNotice('');
    loadTickets();
  };

  const retryTickets = () => {
    setLoadError(undefined);
    loadTickets();
  };

  const retryMessages = () => {
    const s = session();
    if (s) loadMessages(s.token, s.id);
  };

  const nextId = (): number | undefined => {
    rev();
    const s = session();
    if (!s || !server) return undefined;
    const i = server.findIndex((t) => t.id === s.id);
    return i >= 0 ? server[i + 1]?.id : undefined;
  };

  onSettled(() => {
    loadTickets();
  });

  const TicketRow = (props: { ticket: Ticket }) => (
    <li>
      <span data-testid="ticket" onClick={() => openTicket(props.ticket.id)}>
        {label(props.ticket)}
      </span>
      <button data-testid="star" onClick={() => toggleStar(props.ticket.id)}>
        {props.ticket.starred ? 'unstar' : 'star'}
      </button>
    </li>
  );

  const Body = (props: { rows: Ticket[]; empty: string }) => (
    <Switch
      fallback={
        <ul>
          <For each={props.rows} keyed={(t) => t.id}>
            {(item) => <TicketRow ticket={item()} />}
          </For>
        </ul>
      }
    >
      <Match when={!loaded() && loadError() === undefined}>
        <p>loading tickets</p>
      </Match>
      <Match when={!loaded()}>
        <p>{`tickets error: ${loadError() ?? ''}`}</p>
        <button data-testid="retry-tickets" onClick={retryTickets}>
          retry
        </button>
      </Match>
      <Match when={props.rows.length === 0}>
        <p>{props.empty}</p>
      </Match>
    </Switch>
  );

  const TicketView = () => {
    const ticket = () => {
      rev();
      const s = session();
      return s ? shown().find((t) => t.id === s.id) : undefined;
    };
    const status = () => {
      const s = session();
      return s?.error !== undefined ? 'error' : s?.loaded ? 'loaded' : 'loading';
    };
    // replies are listed after the loaded messages only
    const all = (): Message[] => {
      const s = session();
      return s ? [...s.messages, ...(s.loaded ? s.replies : [])] : [];
    };
    return (
      <section data-testid="ticket-view">
        <h2 data-testid="subject">{ticket()?.subject ?? ''}</h2>
        <Show when={ticket()}>
          <button
            data-testid="star"
            onClick={() => {
              const s = session();
              if (s) toggleStar(s.id);
            }}
          >
            {ticket()?.starred ? 'unstar' : 'star'}
          </button>
        </Show>
        <section data-testid="messages">
          <Switch>
            <Match when={status() === 'loading'}>loading messages</Match>
            <Match when={status() === 'error'}>
              <p>{`messages error: ${session()?.error ?? ''}`}</p>
              <button data-testid="retry-messages" onClick={retryMessages}>
                retry
              </button>
            </Match>
            <Match when={status() === 'loaded'}>
              <ul>
                <For each={all()}>{(m) => <li data-testid="message">{`${m.author}: ${m.text}`}</li>}</For>
              </ul>
            </Match>
          </Switch>
        </section>
        <Show when={nextId() !== undefined}>
          <button
            data-testid="next"
            onClick={() => {
              const n = nextId();
              if (n !== undefined) openTicket(n);
            }}
          >
            next
          </button>
        </Show>
      </section>
    );
  };

  return (
    <main>
      <header>
        <span data-testid="unread-count">{`${unreadCount()} unread`}</span>
        <span data-testid="starred-count">{`${starredCount()} starred`}</span>
        <button data-testid="tab-inbox" onClick={() => showTab('inbox')}>
          Inbox
        </button>
        <button data-testid="tab-starred" onClick={() => showTab('starred')}>
          Starred
        </button>
        <button data-testid="refresh" onClick={refresh}>
          Refresh
        </button>
      </header>
      <p data-testid="notice">{notice()}</p>
      <Switch>
        <Match when={view() === 'inbox'}>
          <section data-testid="inbox">
            <input data-testid="filter" value={filter()} onInput={(e) => setFilter(e.currentTarget.value)} />
            <Body rows={inboxRows()} empty="no tickets" />
          </section>
        </Match>
        <Match when={view() === 'starred'}>
          <section data-testid="starred">
            <Body rows={starredRows()} empty="no starred tickets" />
          </section>
        </Match>
        <Match when={view() === 'ticket'}>
          <TicketView />
        </Match>
      </Switch>
    </main>
  );
}
