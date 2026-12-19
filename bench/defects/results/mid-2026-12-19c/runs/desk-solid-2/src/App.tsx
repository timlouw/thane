import { createMemo, createSignal, For, Match, onSettled, Show, Switch } from 'solid-js';
import { fetchMessages, fetchTickets, markRead, setStarred, watchReplies } from './api.js';
import type { Message, Ticket } from './api.d.ts';

type Field = 'starred' | 'unread';
type Entry = { seq: number; value: boolean };
type Marks = Record<number, Partial<Record<Field, Entry[]>>>;
type View = 'inbox' | 'starred' | 'ticket';

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const [server, setServer] = createSignal<Ticket[] | null>(null);
const [loadState, setLoadState] = createSignal<'loading' | 'error' | 'ok'>('loading');
const [loadError, setLoadError] = createSignal('');
const [marks, setMarks] = createSignal<Marks>({});
const [notice, setNotice] = createSignal('');
const [view, setView] = createSignal<View>('inbox');
const [open, setOpen] = createSignal<{ id: number } | null>(null);
const [filter, setFilter] = createSignal('');
let seq = 0;

const tickets = createMemo<Ticket[]>(() => {
  const m = marks();
  return (server() ?? []).map((t) => {
    const mk = m[t.id];
    if (!mk) return t;
    const s = mk.starred;
    const u = mk.unread;
    return {
      ...t,
      starred: s && s.length ? s[s.length - 1]!.value : t.starred,
      unread: u && u.length ? u[u.length - 1]!.value : t.unread,
    };
  });
});

function addEntry(id: number, field: Field, value: boolean): number {
  const n = ++seq;
  setMarks((m) => ({ ...m, [id]: { ...m[id], [field]: [...(m[id]?.[field] ?? []), { seq: n, value }] } }));
  return n;
}
function dropEntry(id: number, field: Field, n: number): void {
  setMarks((m) => ({ ...m, [id]: { ...m[id], [field]: (m[id]?.[field] ?? []).filter((e) => e.seq !== n) } }));
}
function patchServer(id: number, field: Field, value: boolean): void {
  setServer((s) => (s ? s.map((t) => (t.id === id ? { ...t, [field]: value } : t)) : s));
}

function loadTickets(): void {
  setLoadState('loading');
  fetchTickets().then(
    (list) => {
      setServer(list);
      setLoadState('ok');
    },
    (e: unknown) => {
      setLoadError(messageOf(e));
      setLoadState('error');
    },
  );
}

function refresh(): void {
  setNotice('');
  fetchTickets().then(
    (list) => {
      setServer(list);
      setLoadState('ok');
    },
    (e: unknown) => setNotice(`could not refresh: ${messageOf(e)}`),
  );
}

function save(id: number, field: Field, value: boolean, call: Promise<unknown>, label: string): void {
  const n = addEntry(id, field, value);
  call.then(
    () => {
      fetchTickets().then(
        (list) => {
          setServer(list);
          setLoadState('ok');
          dropEntry(id, field, n);
        },
        (e: unknown) => {
          patchServer(id, field, value);
          dropEntry(id, field, n);
          setNotice(`could not refresh: ${messageOf(e)}`);
        },
      );
    },
    (e: unknown) => {
      dropEntry(id, field, n);
      setNotice(`${label}: ${messageOf(e)}`);
    },
  );
}

function toggleStar(id: number): void {
  setNotice('');
  const t = tickets().find((x) => x.id === id);
  if (!t) return;
  const value = !t.starred;
  save(id, 'starred', value, setStarred(id, value), 'could not save star');
}

function openTicket(id: number): void {
  const t = tickets().find((x) => x.id === id);
  setOpen({ id });
  setView('ticket');
  if (t && t.unread) save(id, 'unread', false, markRead(id), 'could not mark read');
}

function Row(props: { t: Ticket }) {
  return (
    <li>
      <span data-testid="ticket" onClick={() => openTicket(props.t.id)}>
        {props.t.subject}
        {props.t.unread && props.t.starred ? ' (unread, starred)' : props.t.unread ? ' (unread)' : props.t.starred ? ' (starred)' : ''}
      </span>
      <button data-testid="star" onClick={() => toggleStar(props.t.id)}>
        {props.t.starred ? 'unstar' : 'star'}
      </button>
    </li>
  );
}

function Loadable(props: { rows: Ticket[]; empty: string }) {
  return (
    <Switch>
      <Match when={loadState() === 'loading'}>
        <p>loading tickets</p>
      </Match>
      <Match when={loadState() === 'error'}>
        <p>tickets error: {loadError()}</p>
        <button data-testid="retry-tickets" onClick={() => loadTickets()}>
          retry
        </button>
      </Match>
      <Match when={props.rows.length === 0}>
        <p>{props.empty}</p>
      </Match>
      <Match when={true}>
        <ul>
          <For each={props.rows} keyed={(t) => t.id}>
            {(t) => <Row t={t()} />}
          </For>
        </ul>
      </Match>
    </Switch>
  );
}

function Inbox() {
  const rows = createMemo(() => {
    const f = filter().toLowerCase();
    return tickets().filter((t) => t.subject.toLowerCase().includes(f));
  });
  return (
    <div data-testid="inbox">
      <input data-testid="filter" value={filter()} onInput={(e) => setFilter(e.currentTarget.value)} />
      <Loadable rows={rows()} empty="no tickets" />
    </div>
  );
}

function Starred() {
  const rows = createMemo(() => tickets().filter((t) => t.starred));
  return (
    <div data-testid="starred">
      <Loadable rows={rows()} empty="no starred tickets" />
    </div>
  );
}

function ticketView(id: number) {
  const [messages, setMessages] = createSignal<Message[] | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  const [replies, setReplies] = createSignal<Message[]>([]);
  let token = 0;
  let alive = true;

  const load = () => {
    const mine = ++token;
    setError(null);
    setMessages(null);
    fetchMessages(id).then(
      (list) => {
        if (alive && mine === token) setMessages(list);
      },
      (e: unknown) => {
        if (alive && mine === token) setError(messageOf(e));
      },
    );
  };

  onSettled(() => {
    load();
    const close = watchReplies(id, (reply) => {
      if (alive) setReplies((r) => [...r, reply]);
    });
    return () => {
      alive = false;
      close();
    };
  });

  const ticket = createMemo(() => tickets().find((t) => t.id === id));
  const next = createMemo(() => {
    const list = server() ?? [];
    const i = list.findIndex((t) => t.id === id);
    return i >= 0 && i + 1 < list.length ? list[i + 1]!.id : null;
  });

  return (
    <div data-testid="ticket-view">
      <h2 data-testid="subject">{ticket()?.subject ?? ''}</h2>
      <button data-testid="star" onClick={() => toggleStar(id)}>
        {ticket()?.starred ? 'unstar' : 'star'}
      </button>
      <Show when={next() !== null}>
        <button data-testid="next" onClick={() => openTicket(next()!)}>
          next
        </button>
      </Show>
      <div data-testid="messages">
        <Show when={error() !== null}>
          <p>messages error: {error()}</p>
          <button data-testid="retry-messages" onClick={() => load()}>
            retry
          </button>
        </Show>
        <Show when={error() === null && messages() === null}>
          <p>loading messages</p>
        </Show>
        <Show when={messages() !== null}>
          <For each={messages()!} keyed={(m) => m.id}>
            {(m) => (
              <div data-testid="message">
                {m().author}: {m().text}
              </div>
            )}
          </For>
          <For each={replies()}>
            {(m) => (
              <div data-testid="message">
                {m.author}: {m.text}
              </div>
            )}
          </For>
        </Show>
      </div>
    </div>
  );
}

export default function App() {
  onSettled(() => {
    setServer(null);
    setMarks({});
    setNotice("");
    setView("inbox");
    setOpen(null);
    setFilter("");
    loadTickets();
  });
  const unread = createMemo(() => tickets().filter((t) => t.unread).length);
  const starred = createMemo(() => tickets().filter((t) => t.starred).length);
  return (
    <div>
      <header>
        <span data-testid="unread-count">{unread()} unread</span>
        <span data-testid="starred-count">{starred()} starred</span>
        <button data-testid="tab-inbox" onClick={() => { setView('inbox'); setOpen(null); }}>
          Inbox
        </button>
        <button data-testid="tab-starred" onClick={() => { setView('starred'); setOpen(null); }}>
          Starred
        </button>
        <button data-testid="refresh" onClick={() => refresh()}>
          refresh
        </button>
        <span data-testid="notice">{notice()}</span>
      </header>
      <Switch>
        <Match when={view() === 'inbox'}>
          <Inbox />
        </Match>
        <Match when={view() === 'starred'}>
          <Starred />
        </Match>
        <Match when={view() === 'ticket'}>
          <Show when={open()} keyed>
            {(o) => ticketView(o.id)}
          </Show>
        </Match>
      </Switch>
    </div>
  );
}
