import { useEffect, useReducer, useRef, useState } from 'react';
import { fetchMessages, fetchTickets, markRead, setStarred, watchReplies } from './api.js';
import type { Message, Ticket } from './api.js';

type Ov = { value: boolean; pending: number; clearSeq: number | null };
type Overlay = { star?: Ov; read?: Ov };
type State = {
  tickets: Ticket[] | null;
  status: 'loading' | 'error' | 'ok';
  error: string;
  applied: number;
  overlays: Record<number, Overlay>;
  notice: string;
};
type Action =
  | { type: 'retry' }
  | { type: 'clearNotice' }
  | { type: 'fetchOk'; seq: number; data: Ticket[] }
  | { type: 'fetchFail'; seq: number; msg: string }
  | { type: 'change'; field: 'star' | 'read'; id: number; value: boolean }
  | { type: 'ok'; field: 'star' | 'read'; id: number; seq: number }
  | { type: 'fail'; field: 'star' | 'read'; id: number; msg: string };

const initial: State = { tickets: null, status: 'loading', error: '', applied: 0, overlays: {}, notice: '' };

function reducer(s: State, a: Action): State {
  switch (a.type) {
    case 'retry':
      return s.tickets ? s : { ...s, status: 'loading' };
    case 'clearNotice':
      return { ...s, notice: '' };
    case 'fetchOk': {
      if (a.seq < s.applied) return s;
      const overlays: Record<number, Overlay> = {};
      for (const [k, o] of Object.entries(s.overlays)) {
        const n: Overlay = {};
        if (o.star && !(o.star.clearSeq !== null && o.star.clearSeq <= a.seq)) n.star = o.star;
        if (o.read && !(o.read.clearSeq !== null && o.read.clearSeq <= a.seq)) n.read = o.read;
        if (n.star || n.read) overlays[Number(k)] = n;
      }
      return { ...s, tickets: a.data, status: 'ok', applied: a.seq, overlays };
    }
    case 'fetchFail':
      if (!s.tickets) return { ...s, status: 'error', error: a.msg };
      return { ...s, notice: `could not refresh: ${a.msg}` };
    case 'change': {
      const o = s.overlays[a.id] ?? {};
      const prev = o[a.field];
      const next: Ov = { value: a.value, pending: (prev?.pending ?? 0) + 1, clearSeq: null };
      return {
        ...s,
        notice: a.field === 'star' ? '' : s.notice,
        overlays: { ...s.overlays, [a.id]: { ...o, [a.field]: next } },
      };
    }
    case 'ok': {
      const o = s.overlays[a.id];
      const prev = o?.[a.field];
      if (!o || !prev) return s;
      const pending = prev.pending - 1;
      return {
        ...s,
        overlays: {
          ...s.overlays,
          [a.id]: { ...o, [a.field]: { ...prev, pending, clearSeq: pending === 0 ? a.seq : null } },
        },
      };
    }
    case 'fail': {
      const o = s.overlays[a.id];
      const prev = o?.[a.field];
      const notice = `${a.field === 'star' ? 'could not save star' : 'could not mark read'}: ${a.msg}`;
      if (!o || !prev) return { ...s, notice };
      const pending = prev.pending - 1;
      const n: Overlay = { ...o };
      if (pending <= 0) delete n[a.field];
      else n[a.field] = { ...prev, pending };
      const overlays = { ...s.overlays };
      if (n.star || n.read) overlays[a.id] = n;
      else delete overlays[a.id];
      return { ...s, notice, overlays };
    }
  }
}

type View = { kind: 'inbox' } | { kind: 'starred' } | { kind: 'ticket'; id: number };

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

function Row({ t, onOpen, onStar }: { t: Ticket; onOpen: (t: Ticket) => void; onStar: (t: Ticket) => void }) {
  const marks = [t.unread ? 'unread' : '', t.starred ? 'starred' : ''].filter(Boolean).join(', ');
  return (
    <li>
      <span data-testid="ticket" onClick={() => onOpen(t)}>
        {t.subject + (marks ? ` (${marks})` : '')}
      </span>
      <button data-testid="star" onClick={() => onStar(t)}>
        {t.starred ? 'unstar' : 'star'}
      </button>
    </li>
  );
}

function TicketView({
  id,
  ticket,
  next,
  onStar,
  onOpenId,
}: {
  id: number;
  ticket: Ticket | undefined;
  next: Ticket | undefined;
  onStar: (t: Ticket) => void;
  onOpenId: (t: Ticket) => void;
}) {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Message[] | null>(null);
  const [error, setError] = useState('');
  const [replies, setReplies] = useState<Message[]>([]);
  const started = useRef(-1);

  useEffect(() => {
    if (started.current === attempt) return;
    started.current = attempt;
    fetchMessages(id).then(
      (m) => setLoaded(m),
      (e: unknown) => setError(msg(e)),
    );
  }, [id, attempt]);

  useEffect(() => {
    const close = watchReplies(id, (r) => setReplies((p) => [...p, r]));
    return close;
  }, [id]);

  return (
    <div data-testid="ticket-view">
      <span data-testid="subject">{ticket?.subject ?? ''}</span>
      {ticket && (
        <button data-testid="star" onClick={() => onStar(ticket)}>
          {ticket.starred ? 'unstar' : 'star'}
        </button>
      )}
      <div data-testid="messages">
        {loaded === null && !error && 'loading messages'}
        {loaded === null && error && (
          <>
            {`messages error: ${error}`}
            <button
              data-testid="retry-messages"
              onClick={() => {
                setError('');
                setAttempt((a) => a + 1);
              }}
            >
              retry
            </button>
          </>
        )}
        {loaded !== null &&
          [...loaded, ...replies].map((m, i) => (
            <div data-testid="message" key={`${i}-${m.id}`}>{`${m.author}: ${m.text}`}</div>
          ))}
      </div>
      {next && (
        <button data-testid="next" onClick={() => onOpenId(next)}>
          next
        </button>
      )}
    </div>
  );
}

export default function App() {
  const [s, dispatch] = useReducer(reducer, initial);
  const [view, setView] = useState<View>({ kind: 'inbox' });
  const [filter, setFilter] = useState('');
  const seqRef = useRef(0);
  const started = useRef(false);

  const load = (seq: number) => {
    fetchTickets().then(
      (data) => dispatch({ type: 'fetchOk', seq, data }),
      (e: unknown) => dispatch({ type: 'fetchFail', seq, msg: msg(e) }),
    );
  };
  const loadNew = () => load(++seqRef.current);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    loadNew();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const tickets: Ticket[] = (s.tickets ?? []).map((t) => {
    const o = s.overlays[t.id];
    return {
      ...t,
      starred: o?.star ? o.star.value : t.starred,
      unread: o?.read ? o.read.value : t.unread,
    };
  });

  const save = (field: 'star' | 'read', id: number, value: boolean) => {
    dispatch({ type: 'change', field, id, value });
    const p = field === 'star' ? setStarred(id, value) : markRead(id);
    p.then(
      () => {
        const seq = ++seqRef.current;
        dispatch({ type: 'ok', field, id, seq });
        load(seq);
      },
      (e: unknown) => dispatch({ type: 'fail', field, id, msg: msg(e) }),
    );
  };
  const onStar = (t: Ticket) => save('star', t.id, !t.starred);
  const onOpen = (t: Ticket) => {
    setView({ kind: 'ticket', id: t.id });
    if (t.unread) save('read', t.id, false);
  };

  const list = (items: Ticket[], empty: string) =>
    s.status === 'loading' ? (
      'loading tickets'
    ) : s.status === 'error' ? (
      <>
        {`tickets error: ${s.error}`}
        <button
          data-testid="retry-tickets"
          onClick={() => {
            dispatch({ type: 'retry' });
            loadNew();
          }}
        >
          retry
        </button>
      </>
    ) : items.length === 0 ? (
      empty
    ) : (
      <ul>
        {items.map((t) => (
          <Row key={t.id} t={t} onOpen={onOpen} onStar={onStar} />
        ))}
      </ul>
    );

  const idx = view.kind === 'ticket' ? tickets.findIndex((t) => t.id === view.id) : -1;

  return (
    <div>
      <header>
        <span data-testid="unread-count">{`${tickets.filter((t) => t.unread).length} unread`}</span>{' '}
        <span data-testid="starred-count">{`${tickets.filter((t) => t.starred).length} starred`}</span>
        <button data-testid="tab-inbox" onClick={() => setView({ kind: 'inbox' })}>
          Inbox
        </button>
        <button data-testid="tab-starred" onClick={() => setView({ kind: 'starred' })}>
          Starred
        </button>
        <button
          data-testid="refresh"
          onClick={() => {
            dispatch({ type: 'clearNotice' });
            loadNew();
          }}
        >
          refresh
        </button>
        <div data-testid="notice">{s.notice}</div>
      </header>
      {view.kind === 'inbox' && (
        <div data-testid="inbox">
          <input data-testid="filter" value={filter} onChange={(e) => setFilter(e.target.value)} />
          {list(
            tickets.filter((t) => t.subject.toLowerCase().includes(filter.toLowerCase())),
            'no tickets',
          )}
        </div>
      )}
      {view.kind === 'starred' && (
        <div data-testid="starred">
          {list(
            tickets.filter((t) => t.starred),
            'no starred tickets',
          )}
        </div>
      )}
      {view.kind === 'ticket' && (
        <TicketView
          key={view.id}
          id={view.id}
          ticket={idx >= 0 ? tickets[idx] : undefined}
          next={idx >= 0 ? tickets[idx + 1] : undefined}
          onStar={onStar}
          onOpenId={onOpen}
        />
      )}
    </div>
  );
}
