import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { fetchMessages, watchReplies } from './api.js';
import type { Message, Ticket } from './api.js';
import { Store } from './store';

type View = { name: 'inbox' } | { name: 'starred' } | { name: 'ticket'; id: number };

function Rows(props: {
  tickets: Ticket[];
  store: Store;
  onOpen: (id: number) => void;
}) {
  return (
    <ul>
      {props.tickets.map((t) => (
        <li key={t.id}>
          <span data-testid="ticket" onClick={() => props.onOpen(t.id)}>
            {label(t)}
          </span>
          <button data-testid="star" onClick={() => props.store.toggleStar(t.id)}>
            {t.starred ? 'unstar' : 'star'}
          </button>
        </li>
      ))}
    </ul>
  );
}

function label(t: Ticket) {
  const marks = [t.unread ? 'unread' : '', t.starred ? 'starred' : ''].filter(Boolean).join(', ');
  return marks ? `${t.subject} (${marks})` : t.subject;
}

function Gate(props: { snap: ReturnType<Store['getSnap']>; store: Store; children: React.ReactNode }) {
  const { snap, store } = props;
  if (snap.tickets === null) {
    if (snap.status === 'error') {
      return (
        <div>
          <p>tickets error: {snap.error}</p>
          <button data-testid="retry-tickets" onClick={() => store.retry()}>
            retry
          </button>
        </div>
      );
    }
    return <p>loading tickets</p>;
  }
  return <>{props.children}</>;
}

type Result = { attempt: number; data?: Message[]; error?: string };

function TicketView(props: { id: number; tickets: Ticket[]; store: Store; onOpen: (id: number) => void }) {
  const { id, tickets, store } = props;
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [replies, setReplies] = useState<Message[]>([]);
  const flight = useRef<{ attempt: number; promise: Promise<Message[]> } | null>(null);

  useEffect(() => {
    let live = true;
    if (flight.current?.attempt !== attempt) {
      flight.current = { attempt, promise: fetchMessages(id) };
    }
    flight.current.promise.then(
      (data) => {
        if (live) setResult({ attempt, data });
      },
      (e: unknown) => {
        if (live) setResult({ attempt, error: e instanceof Error ? e.message : String(e) });
      },
    );
    return () => {
      live = false;
    };
  }, [id, attempt]);

  useEffect(() => {
    let live = true;
    const close = watchReplies(id, (r) => {
      if (live) setReplies((p) => [...p, r]);
    });
    return () => {
      live = false;
      close();
    };
  }, [id]);

  const idx = tickets.findIndex((t) => t.id === id);
  const t = idx >= 0 ? tickets[idx] : undefined;
  const next = idx >= 0 ? tickets[idx + 1] : undefined;
  const current = result && result.attempt === attempt ? result : null;

  return (
    <div data-testid="ticket-view">
      <h2 data-testid="subject">{t?.subject ?? ''}</h2>
      {t && (
        <button data-testid="star" onClick={() => store.toggleStar(id)}>
          {t.starred ? 'unstar' : 'star'}
        </button>
      )}
      {next && (
        <button data-testid="next" onClick={() => props.onOpen(next.id)}>
          next
        </button>
      )}
      <div data-testid="messages">
        {current === null && <p>loading messages</p>}
        {current?.error !== undefined && (
          <div>
            <p>messages error: {current.error}</p>
            <button data-testid="retry-messages" onClick={() => setAttempt((a) => a + 1)}>
              retry
            </button>
          </div>
        )}
        {current?.data && (
          <>
            {[...current.data, ...replies].map((m, i) => (
              <p key={`${i}-${m.id}`} data-testid="message">
                {m.author}: {m.text}
              </p>
            ))}
          </>
        )}
      </div>
    </div>
  );
}

export default function App() {
  const [store] = useState(() => new Store());
  const snap = useSyncExternalStore(store.subscribe, store.getSnap);
  const [view, setView] = useState<View>({ name: 'inbox' });
  const [filter, setFilter] = useState('');

  useEffect(() => {
    store.start();
  }, [store]);

  const tickets = snap.tickets ?? [];
  const open = (id: number) => {
    store.open(id);
    setView({ name: 'ticket', id });
  };
  const f = filter.toLowerCase();
  const shown = tickets.filter((t) => t.subject.toLowerCase().includes(f));
  const starred = tickets.filter((t) => t.starred);

  return (
    <div>
      <header>
        <span data-testid="unread-count">{tickets.filter((t) => t.unread).length} unread</span>{' '}
        <span data-testid="starred-count">{starred.length} starred</span>
        <button data-testid="tab-inbox" onClick={() => setView({ name: 'inbox' })}>
          Inbox
        </button>
        <button data-testid="tab-starred" onClick={() => setView({ name: 'starred' })}>
          Starred
        </button>
        <button data-testid="refresh" onClick={() => store.refresh()}>
          refresh
        </button>
        <span data-testid="notice">{snap.notice}</span>
      </header>
      {view.name === 'inbox' && (
        <div data-testid="inbox">
          <input data-testid="filter" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <Gate snap={snap} store={store}>
            {shown.length === 0 ? <p>no tickets</p> : <Rows tickets={shown} store={store} onOpen={open} />}
          </Gate>
        </div>
      )}
      {view.name === 'starred' && (
        <div data-testid="starred">
          <Gate snap={snap} store={store}>
            {starred.length === 0 ? (
              <p>no starred tickets</p>
            ) : (
              <Rows tickets={starred} store={store} onOpen={open} />
            )}
          </Gate>
        </div>
      )}
      {view.name === 'ticket' && (
        <TicketView key={view.id} id={view.id} tickets={tickets} store={store} onOpen={open} />
      )}
    </div>
  );
}
