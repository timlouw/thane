import { createMemo, createSignal, For, onSettled, Show } from 'solid-js';
import { fetchMessages, fetchTickets, markRead, setStarred, watchReplies } from './api.js';
import type { Message, Ticket } from './api.js';

type Mark = { star?: boolean; starN: number; read?: boolean; readN: number };
type View = 'inbox' | 'starred' | 'ticket';
type Msgs = { status: 'loading' | 'ready' | 'error'; list: Message[]; error: string };

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function App() {
  const [server, setServer] = createSignal<Ticket[] | null>(null);
  const [loadError, setLoadError] = createSignal<string | null>(null);
  const [marks, setMarks] = createSignal<Record<number, Mark>>({});
  const [notice, setNotice] = createSignal('');
  const [view, setView] = createSignal<View>('inbox');
  const [filter, setFilter] = createSignal('');
  const [openId, setOpenId] = createSignal<number | null>(null);
  const [msgs, setMsgs] = createSignal<Msgs>({ status: 'loading', list: [], error: '' });
  const [replies, setReplies] = createSignal<Message[]>([]);

  let closeFeed: (() => void) | null = null;
  let gen = 0;

  const tickets = createMemo<Ticket[]>(() => {
    const m = marks();
    return (server() ?? []).map((t) => {
      const k = m[t.id];
      if (!k) return t;
      return {
        ...t,
        starred: k.star !== undefined && k.starN > 0 ? k.star : t.starred,
        unread: k.read !== undefined && k.readN > 0 ? !k.read : t.unread,
      };
    });
  });

  const editMark = (id: number, f: (k: Mark) => void) => {
    setMarks((all) => {
      const k = { ...(all[id] ?? { starN: 0, readN: 0 }) };
      f(k);
      const next = { ...all };
      if (k.starN <= 0 && k.readN <= 0) delete next[id];
      else next[id] = k;
      return next;
    });
  };

  const loadTickets = (onFail: (m: string) => void) => {
    fetchTickets().then(
      (list) => {
        setServer(list);
        setLoadError(null);
      },
      (e: unknown) => onFail(msg(e)),
    );
  };
  const initialFail = (m: string) => setLoadError(m);
  const refreshFail = (m: string) => {
    if (server() === null) setLoadError(m);
    else setNotice('could not refresh: ' + m);
  };

  loadTickets(initialFail);

  const retryTickets = () => {
    setLoadError(null);
    loadTickets(initialFail);
  };
  const refresh = () => {
    setNotice('');
    loadTickets(refreshFail);
  };

  // A save finished (accepted or declined) and its refetch (if any) has answered.
  const settleStar = (id: number) => editMark(id, (k) => void (k.starN -= 1));
  const settleRead = (id: number) => editMark(id, (k) => void (k.readN -= 1));

  const toggleStar = (id: number) => {
    setNotice('');
    const t = tickets().find((x) => x.id === id);
    if (!t) return;
    const value = !t.starred;
    editMark(id, (k) => {
      k.star = value;
      k.starN += 1;
    });
    setStarred(id, value).then(
      () => {
        fetchTickets().then(
          (list) => {
            setServer(list);
            setLoadError(null);
            settleStar(id);
          },
          (e: unknown) => {
            settleStar(id);
            setNotice('could not refresh: ' + msg(e));
          },
        );
      },
      (e: unknown) => {
        settleStar(id);
        setNotice('could not save star: ' + msg(e));
      },
    );
  };

  const readMark = (id: number) => {
    editMark(id, (k) => {
      k.read = true;
      k.readN += 1;
    });
    markRead(id).then(
      () => {
        fetchTickets().then(
          (list) => {
            setServer(list);
            setLoadError(null);
            settleRead(id);
          },
          (e: unknown) => {
            settleRead(id);
            setNotice('could not refresh: ' + msg(e));
          },
        );
      },
      (e: unknown) => {
        settleRead(id);
        setNotice('could not mark read: ' + msg(e));
      },
    );
  };

  const loadMessages = (id: number, g: number) => {
    setMsgs({ status: 'loading', list: [], error: '' });
    fetchMessages(id).then(
      (list) => {
        if (g === gen) setMsgs({ status: 'ready', list, error: '' });
      },
      (e: unknown) => {
        if (g === gen) setMsgs({ status: 'error', list: [], error: msg(e) });
      },
    );
  };

  const stopFeed = () => {
    if (closeFeed) closeFeed();
    closeFeed = null;
  };

  const openTicket = (id: number) => {
    stopFeed();
    gen += 1;
    const g = gen;
    setOpenId(id);
    setView('ticket');
    setReplies([]);
    const t = tickets().find((x) => x.id === id);
    if (t && t.unread) readMark(id);
    loadMessages(id, g);
    closeFeed = watchReplies(id, (r) => {
      if (g === gen) setReplies((all) => [...all, r]);
    });
  };

  const go = (v: 'inbox' | 'starred') => {
    stopFeed();
    gen += 1;
    setOpenId(null);
    setView(v);
  };

  const nextId = () => {
    const list = server() ?? [];
    const i = list.findIndex((t) => t.id === openId());
    const n = i >= 0 ? list[i + 1] : undefined;
    return n ? n.id : null;
  };

  onSettled(() => () => stopFeed());

  const current = createMemo(() => tickets().find((t) => t.id === openId()));

  const label = (t: Ticket) =>
    t.subject + (t.unread && t.starred ? ' (unread, starred)' : t.unread ? ' (unread)' : t.starred ? ' (starred)' : '');

  const Rows = (props: { list: Ticket[]; empty: string }) => (
    <Show when={props.list.length > 0} fallback={<p>{props.empty}</p>}>
      <ul>
        <For each={props.list}>
          {(t) => (
            <li>
              <span data-testid="ticket" onClick={() => openTicket(t.id)}>
                {label(t)}
              </span>
              <button data-testid="star" onClick={() => toggleStar(t.id)}>
                {t.starred ? 'unstar' : 'star'}
              </button>
            </li>
          )}
        </For>
      </ul>
    </Show>
  );

  const Gate = (props: { children: unknown }) => (
    <Show
      when={server() !== null}
      fallback={
        <Show when={loadError() !== null} fallback={<p>loading tickets</p>}>
          <p>tickets error: {loadError()}</p>
          <button data-testid="retry-tickets" onClick={retryTickets}>
            retry
          </button>
        </Show>
      }
    >
      {props.children as never}
    </Show>
  );

  return (
    <div>
      <header>
        <span data-testid="unread-count">{tickets().filter((t) => t.unread).length} unread</span>{' '}
        <span data-testid="starred-count">{tickets().filter((t) => t.starred).length} starred</span>{' '}
        <button data-testid="tab-inbox" onClick={() => go('inbox')}>
          Inbox
        </button>
        <button data-testid="tab-starred" onClick={() => go('starred')}>
          Starred
        </button>
        <button data-testid="refresh" onClick={refresh}>
          Refresh
        </button>
        <p data-testid="notice">{notice()}</p>
      </header>
      <Show when={view() === 'inbox'}>
        <div data-testid="inbox">
          <Gate>
            <input
              data-testid="filter"
              value={filter()}
              onInput={(e) => setFilter(e.currentTarget.value)}
            />
            <Rows
              list={tickets().filter((t) => t.subject.toLowerCase().includes(filter().toLowerCase()))}
              empty="no tickets"
            />
          </Gate>
        </div>
      </Show>
      <Show when={view() === 'starred'}>
        <div data-testid="starred">
          <Gate>
            <Rows list={tickets().filter((t) => t.starred)} empty="no starred tickets" />
          </Gate>
        </div>
      </Show>
      <Show when={view() === 'ticket'}>
        <div data-testid="ticket-view">
          <span data-testid="subject">{current()?.subject}</span>
          <button data-testid="star" onClick={() => toggleStar(openId()!)}>
            {current()?.starred ? 'unstar' : 'star'}
          </button>
          <Show when={nextId() !== null}>
            <button data-testid="next" onClick={() => openTicket(nextId()!)}>
              next
            </button>
          </Show>
          <div data-testid="messages">
            <Show when={msgs().status === 'loading'}>loading messages</Show>
            <Show when={msgs().status === 'error'}>
              <p>messages error: {msgs().error}</p>
              <button
                data-testid="retry-messages"
                onClick={() => {
                  const id = openId();
                  if (id !== null) loadMessages(id, gen);
                }}
              >
                retry
              </button>
            </Show>
            <Show when={msgs().status === 'ready'}>
              <For each={[...msgs().list, ...replies()]}>
                {(m) => (
                  <div data-testid="message">
                    {m.author}: {m.text}
                  </div>
                )}
              </For>
            </Show>
          </div>
        </div>
      </Show>
    </div>
  );
}
