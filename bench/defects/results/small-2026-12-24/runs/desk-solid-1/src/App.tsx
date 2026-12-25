import { createMemo, createSignal, For, Match, onSettled, Switch } from 'solid-js';
import { fetchMessages, fetchTickets, markRead, setStarred, watchReplies } from './api.js';
import type { Message, Ticket } from './api.js';

type View = 'inbox' | 'starred' | 'ticket';
type Field = 'starred' | 'unread';
// A choice the user made whose save has not yet been confirmed by a tickets read asked after it.
type Save = { seq: number; id: number; field: Field; value: boolean; confirmRead: number | null };
type Session = { token: number; id: number; messages: Message[] | null; error: string | null; replies: Message[] };
type ReadKind = 'first' | 'refresh' | 'save';

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** the value the user last chose for a field of a ticket, or the server's value when there is no choice */
function overlay(saves: Save[], id: number, field: Field, base: boolean): boolean {
  let best: Save | undefined;
  for (const save of saves) {
    if (save.id === id && save.field === field && (best === undefined || save.seq > best.seq)) best = save;
  }
  return best === undefined ? base : best.value;
}

const suffix = (t: Ticket): string => {
  if (t.unread && t.starred) return ' (unread, starred)';
  if (t.unread) return ' (unread)';
  if (t.starred) return ' (starred)';
  return '';
};

export default function App() {
  const [list, setList] = createSignal<Ticket[] | null>(null);
  const [loadError, setLoadError] = createSignal<string | null>(null);
  const [saves, setSaves] = createSignal<Save[]>([]);
  const [notice, setNotice] = createSignal('');
  const [view, setView] = createSignal<View>('inbox');
  const [openId, setOpenId] = createSignal<number | null>(null);
  const [session, setSession] = createSignal<Session | null>(null);
  const [filter, setFilter] = createSignal('');

  let readsAsked = 0;
  let latestRead = 0;
  let saveCount = 0;
  let sessionCount = 0;
  let closeFeed: (() => void) | null = null;

  // The tickets as the page shows them: the last server answer with the user's unconfirmed choices on top.
  const shown = createMemo((): Ticket[] | null => {
    const base = list();
    if (base === null) return null;
    const pending = saves();
    return base.map((t) => ({
      ...t,
      starred: overlay(pending, t.id, 'starred', t.starred),
      unread: overlay(pending, t.id, 'unread', t.unread),
    }));
  });
  const unreadCount = createMemo(() => (shown() ?? []).filter((t) => t.unread).length);
  const starredCount = createMemo(() => (shown() ?? []).filter((t) => t.starred).length);
  const inboxRows = createMemo(() => {
    const q = filter().toLowerCase();
    return (shown() ?? []).filter((t) => t.subject.toLowerCase().includes(q));
  });
  const starredRows = createMemo(() => (shown() ?? []).filter((t) => t.starred));

  /** asks for the tickets; only the newest ask is applied, and only its answer confirms saves asked before it */
  function startRead(kind: ReadKind): number {
    const n = ++readsAsked;
    latestRead = n;
    fetchTickets().then(
      (tickets) => {
        if (n !== latestRead) return;
        setList(tickets);
        setLoadError(null);
        setSaves((all) => all.filter((save) => save.confirmRead === null || save.confirmRead > n));
      },
      (error: unknown) => {
        if (n !== latestRead) return;
        const message = messageOf(error);
        if (list() === null) setLoadError(message);
        if (kind !== 'first') setNotice(`could not refresh: ${message}`);
      },
    );
    return n;
  }

  /** saves one choice: shows it at once, asks the server, and on a decline takes it back */
  function save(id: number, field: Field, value: boolean): void {
    const mine = ++saveCount;
    setSaves((all) => [...all, { seq: mine, id, field, value, confirmRead: null }]);
    const asked: Promise<unknown> = field === 'starred' ? setStarred(id, value) : markRead(id);
    asked.then(
      () => {
        const n = startRead('save');
        setSaves((all) => all.map((s) => (s.seq === mine ? { ...s, confirmRead: n } : s)));
      },
      (error: unknown) => {
        setSaves((all) => all.filter((s) => s.seq !== mine));
        setNotice(`could not ${field === 'starred' ? 'save star' : 'mark read'}: ${messageOf(error)}`);
      },
    );
  }

  function toggleStar(id: number): void {
    setNotice('');
    const t = shown()?.find((x) => x.id === id);
    if (t) save(id, 'starred', !t.starred);
  }

  function closeTicket(): void {
    closeFeed?.();
    closeFeed = null;
    setSession(null);
    setOpenId(null);
  }

  function loadMessages(token: number, id: number): void {
    fetchMessages(id).then(
      (messages) => setSession((s) => (s && s.token === token ? { ...s, messages } : s)),
      (error: unknown) => setSession((s) => (s && s.token === token ? { ...s, error: messageOf(error) } : s)),
    );
  }

  function openTicket(id: number): void {
    closeTicket();
    const token = ++sessionCount;
    setSession({ token, id, messages: null, error: null, replies: [] });
    setOpenId(id);
    setView('ticket');
    closeFeed = watchReplies(id, (reply) => {
      setSession((s) => (s && s.token === token ? { ...s, replies: [...s.replies, reply] } : s));
    });
    loadMessages(token, id);
    const t = shown()?.find((x) => x.id === id);
    if (t?.unread) save(id, 'unread', false);
  }

  function showTab(tab: 'inbox' | 'starred'): void {
    closeTicket();
    setView(tab);
  }

  function retryMessages(): void {
    const s = session();
    if (!s) return;
    setSession({ ...s, error: null });
    loadMessages(s.token, s.id);
  }

  function retryTickets(): void {
    setLoadError(null);
    startRead('first');
  }

  function refreshTickets(): void {
    setNotice('');
    startRead('refresh');
  }

  onSettled(() => {
    startRead('first');
  });

  const starOf = (id: number): boolean => shown()?.find((t) => t.id === id)?.starred ?? false;
  const starButton = (id: number) => (
    <button type="button" data-testid="star" onClick={() => toggleStar(id)}>
      {starOf(id) ? 'unstar' : 'star'}
    </button>
  );

  const row = (t: Ticket) => (
    <li>
      <button type="button" data-testid="ticket" onClick={() => openTicket(t.id)}>
        {`${t.subject}${suffix(t)}`}
      </button>
      {starButton(t.id)}
    </li>
  );

  const status = () =>
    shown() === null ? (
      loadError() === null ? (
        <p>loading tickets</p>
      ) : (
        <>
          <p>{`tickets error: ${loadError() ?? ''}`}</p>
          <button type="button" data-testid="retry-tickets" onClick={retryTickets}>
            retry
          </button>
        </>
      )
    ) : null;

  const messagesBody = () => {
    const s = session();
    if (!s) return null;
    if (s.messages === null) {
      return s.error === null ? (
        <p>loading messages</p>
      ) : (
        <>
          <p>{`messages error: ${s.error}`}</p>
          <button type="button" data-testid="retry-messages" onClick={retryMessages}>
            retry
          </button>
        </>
      );
    }
    return (
      <For each={[...s.messages, ...s.replies]}>
        {(m) => <p data-testid="message">{`${m.author}: ${m.text}`}</p>}
      </For>
    );
  };

  const subjectText = () => shown()?.find((t) => t.id === openId())?.subject ?? '';

  const nextId = (): number | null => {
    const all = shown();
    const id = openId();
    if (!all || id === null) return null;
    const i = all.findIndex((t) => t.id === id);
    return i >= 0 && i + 1 < all.length ? (all[i + 1]?.id ?? null) : null;
  };

  return (
    <main>
      <header>
        <p data-testid="unread-count">{`${unreadCount()} unread`}</p>
        <p data-testid="starred-count">{`${starredCount()} starred`}</p>
        <button type="button" data-testid="tab-inbox" onClick={() => showTab('inbox')}>
          Inbox
        </button>
        <button type="button" data-testid="tab-starred" onClick={() => showTab('starred')}>
          Starred
        </button>
        <button type="button" data-testid="refresh" onClick={refreshTickets}>
          Refresh
        </button>
        <p data-testid="notice">{notice()}</p>
      </header>
      <Switch>
        <Match when={view() === 'inbox'}>
          <section data-testid="inbox">
            <input
              type="text"
              data-testid="filter"
              value={filter()}
              onInput={(e) => setFilter(e.currentTarget.value)}
            />
            {status()}
            {shown() !== null && inboxRows().length === 0 ? <p>no tickets</p> : null}
            <ul>
              <For each={inboxRows()}>{(t) => row(t)}</For>
            </ul>
          </section>
        </Match>
        <Match when={view() === 'starred'}>
          <section data-testid="starred">
            {status()}
            {shown() !== null && starredRows().length === 0 ? <p>no starred tickets</p> : null}
            <ul>
              <For each={starredRows()}>{(t) => row(t)}</For>
            </ul>
          </section>
        </Match>
        <Match when={view() === 'ticket'}>
          <section data-testid="ticket-view">
            <h2 data-testid="subject">{subjectText()}</h2>
            {openId() === null ? null : starButton(openId() as number)}
            <div data-testid="messages">{messagesBody()}</div>
            {nextId() === null ? null : (
              <button
                type="button"
                data-testid="next"
                onClick={() => {
                  const n = nextId();
                  if (n !== null) openTicket(n);
                }}
              >
                next
              </button>
            )}
          </section>
        </Match>
      </Switch>
    </main>
  );
}
