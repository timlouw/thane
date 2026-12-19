import { createMemo, createSignal, For, Match, Show, Switch } from 'solid-js';
import { fetchMessages, fetchTickets, markRead, setStarred, watchReplies } from './api.js';
import type { Message, Ticket } from './api.d.ts';

type Field = { value: boolean; latest: number; out: Set<number>; tok: number | undefined };
type Overrides = { starred?: Field; unread?: Field };
type View = 'inbox' | 'starred' | 'ticket';

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function App() {
  // ---- tickets: plain state plus a version signal ----
  let server: Ticket[] | undefined;
  const ov = new Map<number, Overrides>();
  const [ver, setVer] = createSignal(0);
  const bump = () => setVer((v) => v + 1);
  const [status, setStatus] = createSignal<'loading' | 'error' | 'ok'>('loading');
  const [loadError, setLoadError] = createSignal('');
  const [notice, setNotice] = createSignal('');
  let fetchTok = 0;
  let applied = 0;
  let counter = 0;

  const show = (): Ticket[] => {
    if (!server) return [];
    return server.map((t) => {
      const o = ov.get(t.id);
      if (!o) return t;
      return {
        ...t,
        starred: o.starred ? o.starred.value : t.starred,
        unread: o.unread ? o.unread.value : t.unread,
      };
    });
  };
  const tickets = createMemo(() => {
    ver();
    return show();
  });
  const unreadCount = () => tickets().filter((t) => t.unread).length;
  const starredCount = () => tickets().filter((t) => t.starred).length;

  const startFetch = (): number => {
    const tok = ++fetchTok;
    fetchTickets().then(
      (data) => {
        if (tok > applied) {
          applied = tok;
          server = data;
          for (const [id, o] of [...ov]) {
            for (const k of ['starred', 'unread'] as const) {
              const f = o[k];
              if (f && f.out.size === 0 && f.tok !== undefined && f.tok <= tok) delete o[k];
            }
            if (!o.starred && !o.unread) ov.delete(id);
          }
          setStatus('ok');
          bump();
        }
      },
      (e) => {
        if (!server) {
          setLoadError(messageOf(e));
          setStatus('error');
        } else {
          setNotice(`could not refresh: ${messageOf(e)}`);
        }
      },
    );
    return tok;
  };

  startFetch();

  const retryTickets = () => {
    setStatus('loading');
    startFetch();
  };
  const refresh = () => {
    setNotice('');
    startFetch();
  };

  const save = (
    id: number,
    kind: 'starred' | 'unread',
    value: boolean,
    call: () => Promise<unknown>,
    failure: string,
  ) => {
    let o = ov.get(id);
    if (!o) {
      o = {};
      ov.set(id, o);
    }
    const f: Field = o[kind] ?? { value, latest: 0, out: new Set(), tok: undefined };
    o[kind] = f;
    f.value = value;
    const seq = ++counter;
    f.latest = seq;
    f.out.add(seq);
    bump();
    call().then(
      () => {
        f.out.delete(seq);
        f.tok = startFetch();
      },
      (e) => {
        f.out.delete(seq);
        if (seq === f.latest) {
          const cur = ov.get(id);
          if (cur && cur[kind] === f) {
            delete cur[kind];
            if (!cur.starred && !cur.unread) ov.delete(id);
          }
          bump();
        }
        setNotice(`${failure}: ${messageOf(e)}`);
      },
    );
  };

  const toggleStar = (id: number) => {
    setNotice('');
    const t = show().find((x) => x.id === id);
    if (!t) return;
    const value = !t.starred;
    save(id, 'starred', value, () => setStarred(id, value), 'could not save star');
  };

  // ---- views and the open ticket ----
  const [view, setView] = createSignal<View>('inbox');
  const [filter, setFilter] = createSignal('');
  const [openId, setOpenId] = createSignal(0);
  const [msgStatus, setMsgStatus] = createSignal<'loading' | 'error' | 'ok'>('loading');
  const [msgError, setMsgError] = createSignal('');
  const [msgs, setMsgs] = createSignal<Message[]>([]);
  const [replies, setReplies] = createSignal<Message[]>([]);
  let seq = 0;
  let reqTok = 0;
  let closeFeed: (() => void) | undefined;

  const stopFeed = () => {
    if (closeFeed) closeFeed();
    closeFeed = undefined;
  };

  const loadMessages = (id: number, mySeq: number) => {
    const tok = ++reqTok;
    setMsgStatus('loading');
    fetchMessages(id).then(
      (m) => {
        if (mySeq === seq && tok === reqTok) {
          setMsgs(m);
          setMsgStatus('ok');
        }
      },
      (e) => {
        if (mySeq === seq && tok === reqTok) {
          setMsgError(messageOf(e));
          setMsgStatus('error');
        }
      },
    );
  };

  const openTicket = (id: number) => {
    stopFeed();
    const mySeq = ++seq;
    setOpenId(id);
    setMsgs([]);
    setReplies([]);
    setView('ticket');
    loadMessages(id, mySeq);
    closeFeed = watchReplies(id, (r) => {
      if (mySeq === seq) setReplies((rs) => [...rs, r]);
    });
    const t = show().find((x) => x.id === id);
    if (t && t.unread) {
      save(id, 'unread', false, () => markRead(id), 'could not mark read');
    }
  };

  const goto = (v: 'inbox' | 'starred') => {
    stopFeed();
    seq++;
    setView(v);
  };

  const current = () => tickets().find((t) => t.id === openId());
  const nextId = () => {
    const list = tickets();
    const i = list.findIndex((t) => t.id === openId());
    return i >= 0 && i + 1 < list.length ? list[i + 1]!.id : undefined;
  };
  const inboxRows = () => {
    const f = filter().toLowerCase();
    return tickets().filter((t) => t.subject.toLowerCase().includes(f));
  };
  const starredRows = () => tickets().filter((t) => t.starred);

  const label = (t: Ticket) =>
    t.subject + (t.unread && t.starred ? ' (unread, starred)' : t.unread ? ' (unread)' : t.starred ? ' (starred)' : '');

  const Rows = (props: { rows: Ticket[]; empty: string }) => (
    <Switch>
      <Match when={status() === 'loading'}>
        <p>loading tickets</p>
      </Match>
      <Match when={status() === 'error'}>
        <p>tickets error: {loadError()}</p>
        <button data-testid="retry-tickets" onClick={retryTickets}>
          retry
        </button>
      </Match>
      <Match when={props.rows.length === 0}>
        <p>{props.empty}</p>
      </Match>
      <Match when={true}>
        <ul>
          <For each={props.rows} keyed={(t) => t.id}>
            {(t) => (
              <li>
                <span data-testid="ticket" onClick={() => openTicket(t().id)}>
                  {label(t())}
                </span>
                <button data-testid="star" onClick={() => toggleStar(t().id)}>
                  {t().starred ? 'unstar' : 'star'}
                </button>
              </li>
            )}
          </For>
        </ul>
      </Match>
    </Switch>
  );

  return (
    <div>
      <header>
        <span data-testid="unread-count">{unreadCount()} unread</span>{' '}
        <span data-testid="starred-count">{starredCount()} starred</span>{' '}
        <button data-testid="tab-inbox" onClick={() => goto('inbox')}>
          Inbox
        </button>
        <button data-testid="tab-starred" onClick={() => goto('starred')}>
          Starred
        </button>
        <button data-testid="refresh" onClick={refresh}>
          Refresh
        </button>
        <div data-testid="notice">{notice()}</div>
      </header>
      <Switch>
        <Match when={view() === 'inbox'}>
          <div data-testid="inbox">
            <input
              data-testid="filter"
              type="text"
              value={filter()}
              onInput={(e) => setFilter(e.currentTarget.value)}
            />
            <Rows rows={inboxRows()} empty="no tickets" />
          </div>
        </Match>
        <Match when={view() === 'starred'}>
          <div data-testid="starred">
            <Rows rows={starredRows()} empty="no starred tickets" />
          </div>
        </Match>
        <Match when={view() === 'ticket'}>
          <div data-testid="ticket-view">
            <h2 data-testid="subject">{current()?.subject ?? ''}</h2>
            <button
              data-testid="star"
              onClick={() => {
                const c = current();
                if (c) toggleStar(c.id);
              }}
            >
              {current()?.starred ? 'unstar' : 'star'}
            </button>
            <div data-testid="messages">
              <Switch>
                <Match when={msgStatus() === 'loading'}>
                  <p>loading messages</p>
                </Match>
                <Match when={msgStatus() === 'error'}>
                  <p>messages error: {msgError()}</p>
                  <button data-testid="retry-messages" onClick={() => loadMessages(openId(), seq)}>
                    retry
                  </button>
                </Match>
                <Match when={true}>
                  <For each={[...msgs(), ...replies()]}>
                    {(m) => (
                      <p data-testid="message">
                        {m.author}: {m.text}
                      </p>
                    )}
                  </For>
                </Match>
              </Switch>
            </div>
            <Show when={nextId()}>
              {(n) => (
                <button data-testid="next" onClick={() => openTicket(n())}>
                  next
                </button>
              )}
            </Show>
          </div>
        </Match>
      </Switch>
    </div>
  );
}
