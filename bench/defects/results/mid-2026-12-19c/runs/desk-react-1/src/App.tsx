import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchMessages, fetchTickets, markRead, setStarred, watchReplies } from './api.js';
import type { Message, Ticket } from './api.js';

type Choice = { star?: { value: boolean; saves: number }; read?: { saves: number } };
type Choices = Record<number, Choice>;
type View = 'inbox' | 'starred' | 'ticket';
type Status = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready' };

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

function label(t: Ticket): string {
  const marks = [t.unread ? 'unread' : '', t.starred ? 'starred' : ''].filter(Boolean).join(', ');
  return marks ? `${t.subject} (${marks})` : t.subject;
}

function Row(props: { ticket: Ticket; onOpen: (id: number) => void; onStar: (id: number) => void }) {
  const { ticket, onOpen, onStar } = props;
  return (
    <li>
      <span data-testid="ticket" onClick={() => onOpen(ticket.id)}>
        {label(ticket)}
      </span>
      <button data-testid="star" onClick={() => onStar(ticket.id)}>
        {ticket.starred ? 'unstar' : 'star'}
      </button>
    </li>
  );
}

function TicketsGate(props: {
  status: Status;
  testid: string;
  onRetry: () => void;
  children: React.ReactNode;
}) {
  const { status } = props;
  return (
    <div data-testid={props.testid}>
      {status.kind === 'loading' && <p>loading tickets</p>}
      {status.kind === 'error' && (
        <div>
          <p>tickets error: {status.message}</p>
          <button data-testid="retry-tickets" onClick={props.onRetry}>
            retry
          </button>
        </div>
      )}
      {status.kind === 'ready' && props.children}
    </div>
  );
}

function TicketView(props: { ticket: Ticket | undefined; id: number; next: number | null; onOpen: (id: number) => void; onStar: (id: number) => void }) {
  const { id, ticket } = props;
  const [loaded, setLoaded] = useState<Message[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [replies, setReplies] = useState<Message[]>([]);

  useEffect(() => {
    let live = true;
    fetchMessages(id).then(
      (m) => {
        if (live) setLoaded(m);
      },
      (e: unknown) => {
        if (live) setError(messageOf(e));
      },
    );
    return () => {
      live = false;
    };
  }, [id, attempt]);

  useEffect(() => {
    let live = true;
    const close = watchReplies(id, (r) => {
      if (live) setReplies((prev) => [...prev, r]);
    });
    return () => {
      live = false;
      close();
    };
  }, [id]);

  const retry = () => {
    setError(null);
    setLoaded(null);
    setAttempt((a) => a + 1);
  };

  return (
    <div data-testid="ticket-view">
      <h2 data-testid="subject">{ticket ? ticket.subject : ''}</h2>
      <button data-testid="star" onClick={() => props.onStar(id)}>
        {ticket?.starred ? 'unstar' : 'star'}
      </button>
      <div data-testid="messages">
        {error !== null ? (
          <div>
            <p>messages error: {error}</p>
            <button data-testid="retry-messages" onClick={retry}>
              retry
            </button>
          </div>
        ) : loaded === null ? (
          <p>loading messages</p>
        ) : (
          [...loaded, ...replies].map((m, i) => (
            <p key={i} data-testid="message">
              {m.author}: {m.text}
            </p>
          ))
        )}
      </div>
      {props.next !== null && (
        <button data-testid="next" onClick={() => props.onOpen(props.next as number)}>
          next
        </button>
      )}
    </div>
  );
}

export default function App() {
  const [base, setBase] = useState<Ticket[]>([]);
  const [status, setStatus] = useState<Status>({ kind: 'loading' });
  const [choices, setChoices] = useState<Choices>({});
  const [notice, setNotice] = useState('');
  const [view, setView] = useState<View>('inbox');
  const [openId, setOpenId] = useState<number | null>(null);
  const [filter, setFilter] = useState('');

  const seq = useRef(0);
  const applied = useRef(0);
  const hasLoaded = useRef(false);
  const started = useRef(false);

  const tickets: Ticket[] = base.map((t) => {
    const c = choices[t.id];
    if (!c) return t;
    return {
      ...t,
      starred: c.star ? c.star.value : t.starred,
      unread: c.read ? false : t.unread,
    };
  });

  const runFetch = useCallback((kind: 'first' | 'refresh', done?: () => void) => {
    const mine = ++seq.current;
    fetchTickets().then(
      (list) => {
        if (mine > applied.current) {
          applied.current = mine;
          hasLoaded.current = true;
          setBase(list);
          setStatus({ kind: 'ready' });
        }
        done?.();
      },
      (e: unknown) => {
        const message = messageOf(e);
        if (!hasLoaded.current) setStatus({ kind: 'error', message });
        else setNotice(`could not refresh: ${message}`);
        void kind;
        done?.();
      },
    );
  }, []);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    runFetch('first');
  }, [runFetch]);

  const settle = (id: number, field: 'star' | 'read') => {
    setChoices((prev) => {
      const c = prev[id];
      const f = c?.[field];
      if (!c || !f) return prev;
      const next: Choice = { ...c };
      if (f.saves > 1) {
        next[field] = { ...f, saves: f.saves - 1 } as never;
      } else {
        delete next[field];
      }
      const out = { ...prev };
      if (next.star || next.read) out[id] = next;
      else delete out[id];
      return out;
    });
  };

  const retryTickets = () => {
    setStatus({ kind: 'loading' });
    runFetch('first');
  };

  const refresh = () => {
    setNotice('');
    if (!hasLoaded.current) setStatus({ kind: 'loading' });
    runFetch('refresh');
  };

  const toggleStar = (id: number) => {
    setNotice('');
    const cur = tickets.find((t) => t.id === id);
    if (!cur) return;
    const value = !cur.starred;
    setChoices((prev) => {
      const c = prev[id] ?? {};
      return { ...prev, [id]: { ...c, star: { value, saves: (c.star?.saves ?? 0) + 1 } } };
    });
    setStarred(id, value).then(
      () => runFetch('refresh', () => settle(id, 'star')),
      (e: unknown) => {
        settle(id, 'star');
        setNotice(`could not save star: ${messageOf(e)}`);
      },
    );
  };

  const open = (id: number) => {
    setOpenId(id);
    setView('ticket');
    const cur = tickets.find((t) => t.id === id);
    if (cur && cur.unread) {
      setChoices((prev) => {
        const c = prev[id] ?? {};
        return { ...prev, [id]: { ...c, read: { saves: (c.read?.saves ?? 0) + 1 } } };
      });
      markRead(id).then(
        () => runFetch('refresh', () => settle(id, 'read')),
        (e: unknown) => {
          settle(id, 'read');
          setNotice(`could not mark read: ${messageOf(e)}`);
        },
      );
    }
  };

  const unreadCount = tickets.filter((t) => t.unread).length;
  const starredCount = tickets.filter((t) => t.starred).length;
  const needle = filter.toLowerCase();
  const shownInbox = tickets.filter((t) => t.subject.toLowerCase().includes(needle));
  const shownStarred = tickets.filter((t) => t.starred);

  const idx = openId === null ? -1 : base.findIndex((t) => t.id === openId);
  const nextTicket = idx >= 0 && idx + 1 < base.length ? base[idx + 1]! : null;

  return (
    <div>
      <header>
        <span data-testid="unread-count">{unreadCount} unread</span>{' '}
        <span data-testid="starred-count">{starredCount} starred</span>
        <button data-testid="tab-inbox" onClick={() => setView('inbox')}>
          Inbox
        </button>
        <button data-testid="tab-starred" onClick={() => setView('starred')}>
          Starred
        </button>
        <button data-testid="refresh" onClick={refresh}>
          Refresh
        </button>
        <div data-testid="notice">{notice}</div>
      </header>
      {view === 'inbox' && (
        <TicketsGate status={status} testid="inbox" onRetry={retryTickets}>
          <input data-testid="filter" value={filter} onChange={(e) => setFilter(e.target.value)} />
          {shownInbox.length === 0 ? (
            <p>no tickets</p>
          ) : (
            <ul>
              {shownInbox.map((t) => (
                <Row key={t.id} ticket={t} onOpen={open} onStar={toggleStar} />
              ))}
            </ul>
          )}
        </TicketsGate>
      )}
      {view === 'starred' && (
        <TicketsGate status={status} testid="starred" onRetry={retryTickets}>
          {shownStarred.length === 0 ? (
            <p>no starred tickets</p>
          ) : (
            <ul>
              {shownStarred.map((t) => (
                <Row key={t.id} ticket={t} onOpen={open} onStar={toggleStar} />
              ))}
            </ul>
          )}
        </TicketsGate>
      )}
      {view === 'ticket' && openId !== null && (
        <TicketView
          key={openId}
          id={openId}
          ticket={tickets.find((t) => t.id === openId)}
          next={nextTicket ? nextTicket.id : null}
          onOpen={open}
          onStar={toggleStar}
        />
      )}
    </div>
  );
}
