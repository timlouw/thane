import { useEffect, useReducer, useRef, type Dispatch } from 'react';
import { fetchMessages, fetchTickets, markRead, setStarred, watchReplies } from './api.js';
import type { Message, Ticket } from './api.js';

type Field = 'starred' | 'unread';
type View = 'inbox' | 'starred' | 'ticket';

/** A user's choice for one field of a ticket, kept until the tickets read after its save arrive */
type Overlay = { seq: number; id: number; field: Field; value: boolean; acceptedAt: number | null };
type Open = { id: number; session: number };
type Messages = { session: number; status: 'loading' | 'error' | 'ok'; items: Message[]; error: string };

type State = {
  /** the last answer of fetchTickets, in the server's order */
  tickets: Ticket[] | null;
  loadError: string | null;
  /** the issue number of the newest tickets answer applied so far */
  lastApplied: number;
  notice: string;
  view: View;
  filter: string;
  open: Open | null;
  messages: Messages | null;
  replies: Message[];
  overlays: Overlay[];
};

type Action =
  | { type: 'loadRequested' }
  | { type: 'loadAnswered'; issue: number; tickets: Ticket[] }
  | { type: 'loadFailed'; issue: number; message: string }
  | { type: 'showView'; view: 'inbox' | 'starred' }
  | { type: 'filter'; value: string }
  | { type: 'opened'; id: number; session: number }
  | { type: 'messagesRequested'; session: number }
  | { type: 'messagesAnswered'; session: number; items: Message[] }
  | { type: 'messagesFailed'; session: number; message: string }
  | { type: 'reply'; session: number; reply: Message }
  | { type: 'noticeCleared' }
  | { type: 'saveStarted'; seq: number; id: number; field: Field; value: boolean }
  | { type: 'saveAccepted'; seq: number; stamp: number }
  | { type: 'saveDeclined'; seq: number; field: Field; message: string };

const initialState: State = {
  tickets: null,
  loadError: null,
  lastApplied: 0,
  notice: '',
  view: 'inbox',
  filter: '',
  open: null,
  messages: null,
  replies: [],
  overlays: [],
};

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** what a field of a ticket shows: the newest user choice still held, else the server's last answer */
function valueOf(overlays: Overlay[], ticket: Ticket, field: Field): boolean {
  let latest: Overlay | undefined;
  for (const o of overlays) {
    if (o.id === ticket.id && o.field === field && (latest === undefined || o.seq > latest.seq)) latest = o;
  }
  return latest ? latest.value : ticket[field];
}

function messagesOf(state: State, session: number): Messages | null {
  return state.messages !== null && state.messages.session === session ? state.messages : null;
}

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'loadRequested':
      return { ...state, loadError: null };
    case 'loadAnswered': {
      if (action.issue < state.lastApplied) return state;
      return {
        ...state,
        tickets: action.tickets,
        lastApplied: action.issue,
        loadError: null,
        overlays: state.overlays.filter((o) => o.acceptedAt === null || o.acceptedAt > action.issue),
      };
    }
    case 'loadFailed': {
      if (state.tickets === null) return { ...state, loadError: action.message };
      if (action.issue < state.lastApplied) return state;
      return { ...state, notice: `could not refresh: ${action.message}` };
    }
    case 'showView':
      return { ...state, view: action.view, open: null, messages: null, replies: [] };
    case 'filter':
      return { ...state, filter: action.value };
    case 'opened':
      return {
        ...state,
        view: 'ticket',
        open: { id: action.id, session: action.session },
        messages: { session: action.session, status: 'loading', items: [], error: '' },
        replies: [],
      };
    case 'messagesRequested': {
      const m = messagesOf(state, action.session);
      return m ? { ...state, messages: { ...m, status: 'loading', error: '' } } : state;
    }
    case 'messagesAnswered': {
      const m = messagesOf(state, action.session);
      return m ? { ...state, messages: { ...m, status: 'ok', items: action.items, error: '' } } : state;
    }
    case 'messagesFailed': {
      const m = messagesOf(state, action.session);
      return m ? { ...state, messages: { ...m, status: 'error', error: action.message } } : state;
    }
    case 'reply':
      return state.open !== null && state.open.session === action.session
        ? { ...state, replies: [...state.replies, action.reply] }
        : state;
    case 'noticeCleared':
      return { ...state, notice: '' };
    case 'saveStarted':
      return {
        ...state,
        overlays: [
          ...state.overlays,
          { seq: action.seq, id: action.id, field: action.field, value: action.value, acceptedAt: null },
        ],
      };
    case 'saveAccepted':
      return {
        ...state,
        overlays: state.overlays.map((o) => (o.seq === action.seq ? { ...o, acceptedAt: action.stamp } : o)),
      };
    case 'saveDeclined':
      return {
        ...state,
        overlays: state.overlays.filter((o) => o.seq !== action.seq),
        notice:
          action.field === 'starred'
            ? `could not save star: ${action.message}`
            : `could not mark read: ${action.message}`,
      };
  }
}

function load(dispatch: Dispatch<Action>, issue: number, request: Promise<Ticket[]>): void {
  request.then(
    (tickets) => dispatch({ type: 'loadAnswered', issue, tickets }),
    (e: unknown) => dispatch({ type: 'loadFailed', issue, message: messageOf(e) }),
  );
}

function loadMessages(dispatch: Dispatch<Action>, session: number, id: number): void {
  fetchMessages(id).then(
    (items) => dispatch({ type: 'messagesAnswered', session, items }),
    (e: unknown) => dispatch({ type: 'messagesFailed', session, message: messageOf(e) }),
  );
}

function TicketRow({
  ticket,
  onOpen,
  onStar,
}: {
  ticket: Ticket;
  onOpen: (t: Ticket) => void;
  onStar: (t: Ticket) => void;
}) {
  const suffix =
    ticket.unread && ticket.starred
      ? ' (unread, starred)'
      : ticket.unread
        ? ' (unread)'
        : ticket.starred
          ? ' (starred)'
          : '';
  return (
    <li>
      <button type="button" data-testid="ticket" onClick={() => onOpen(ticket)}>
        {`${ticket.subject}${suffix}`}
      </button>
      <button type="button" data-testid="star" onClick={() => onStar(ticket)}>
        {ticket.starred ? 'unstar' : 'star'}
      </button>
    </li>
  );
}

function TicketList({
  all,
  loadError,
  keep,
  empty,
  onRetry,
  onOpen,
  onStar,
}: {
  all: Ticket[] | null;
  loadError: string | null;
  keep: (t: Ticket) => boolean;
  empty: string;
  onRetry: () => void;
  onOpen: (t: Ticket) => void;
  onStar: (t: Ticket) => void;
}) {
  if (all === null) {
    if (loadError === null) return <p>loading tickets</p>;
    return (
      <>
        <p>{`tickets error: ${loadError}`}</p>
        <button type="button" data-testid="retry-tickets" onClick={onRetry}>
          retry
        </button>
      </>
    );
  }
  const rows = all.filter(keep);
  if (rows.length === 0) return <p>{empty}</p>;
  return (
    <ul>
      {rows.map((t) => (
        <TicketRow key={t.id} ticket={t} onOpen={onOpen} onStar={onStar} />
      ))}
    </ul>
  );
}

export default function App() {
  const [state, dispatch] = useReducer(reducer, initialState);
  // Issue numbers for requests and stamps for saves; read only in event handlers, never in render.
  const clock = useRef(1);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    load(dispatch, 1, fetchTickets());
  }, []);

  // One reply feed, open while a ticket is shown; leaving the view or opening another ticket closes it.
  const open = state.open;
  useEffect(() => {
    if (open === null) return;
    const session = open.session;
    return watchReplies(open.id, (reply) => dispatch({ type: 'reply', session, reply }));
  }, [open]);

  const stamp = (): number => ++clock.current;

  const shown: Ticket[] | null =
    state.tickets === null
      ? null
      : state.tickets.map((t) => ({
          ...t,
          unread: valueOf(state.overlays, t, 'unread'),
          starred: valueOf(state.overlays, t, 'starred'),
        }));
  const list = shown ?? [];
  const unreadCount = list.filter((t) => t.unread).length;
  const starredCount = list.filter((t) => t.starred).length;

  const current = state.open;
  const index = current === null ? -1 : list.findIndex((t) => t.id === current.id);
  const ticket: Ticket | undefined = index >= 0 ? list[index] : undefined;
  const next: Ticket | undefined = index >= 0 ? list[index + 1] : undefined;

  function refetch() {
    const issue = stamp();
    dispatch({ type: 'loadRequested' });
    load(dispatch, issue, fetchTickets());
  }

  function save(id: number, field: Field, value: boolean) {
    const seq = stamp();
    dispatch({ type: 'saveStarted', seq, id, field, value });
    const request: Promise<unknown> = field === 'starred' ? setStarred(id, value) : markRead(id);
    request.then(
      () => {
        dispatch({ type: 'saveAccepted', seq, stamp: stamp() });
        refetch();
      },
      (e: unknown) => dispatch({ type: 'saveDeclined', seq, field, message: messageOf(e) }),
    );
  }

  function toggleStar(t: Ticket) {
    dispatch({ type: 'noticeCleared' });
    save(t.id, 'starred', !t.starred);
  }

  function openTicket(t: Ticket) {
    const session = stamp();
    dispatch({ type: 'opened', id: t.id, session });
    if (t.unread) save(t.id, 'unread', false);
    loadMessages(dispatch, session, t.id);
  }

  const filter = state.filter.toLowerCase();

  return (
    <main>
      <header>
        <p data-testid="unread-count">{`${unreadCount} unread`}</p>
        <p data-testid="starred-count">{`${starredCount} starred`}</p>
        <nav>
          <button type="button" data-testid="tab-inbox" onClick={() => dispatch({ type: 'showView', view: 'inbox' })}>
            Inbox
          </button>
          <button
            type="button"
            data-testid="tab-starred"
            onClick={() => dispatch({ type: 'showView', view: 'starred' })}
          >
            Starred
          </button>
          <button
            type="button"
            data-testid="refresh"
            onClick={() => {
              dispatch({ type: 'noticeCleared' });
              refetch();
            }}
          >
            refresh
          </button>
        </nav>
        <p data-testid="notice">{state.notice}</p>
      </header>

      {state.view === 'inbox' && (
        <section data-testid="inbox">
          <input
            type="text"
            data-testid="filter"
            value={state.filter}
            onChange={(e) => dispatch({ type: 'filter', value: e.target.value })}
          />
          <TicketList
            all={shown}
            loadError={state.loadError}
            keep={(t) => t.subject.toLowerCase().includes(filter)}
            empty="no tickets"
            onRetry={refetch}
            onOpen={openTicket}
            onStar={toggleStar}
          />
        </section>
      )}

      {state.view === 'starred' && (
        <section data-testid="starred">
          <TicketList
            all={shown}
            loadError={state.loadError}
            keep={(t) => t.starred}
            empty="no starred tickets"
            onRetry={refetch}
            onOpen={openTicket}
            onStar={toggleStar}
          />
        </section>
      )}

      {state.view === 'ticket' && current !== null && (
        <section data-testid="ticket-view">
          <div>
            <span data-testid="subject">{ticket?.subject ?? ''}</span>
            {ticket && (
              <button type="button" data-testid="star" onClick={() => toggleStar(ticket)}>
                {ticket.starred ? 'unstar' : 'star'}
              </button>
            )}
          </div>

          <section data-testid="messages">
            {state.messages?.status === 'loading' && <p>loading messages</p>}
            {state.messages?.status === 'error' && (
              <>
                <p>{`messages error: ${state.messages.error}`}</p>
                <button
                  type="button"
                  data-testid="retry-messages"
                  onClick={() => {
                    dispatch({ type: 'messagesRequested', session: current.session });
                    loadMessages(dispatch, current.session, current.id);
                  }}
                >
                  retry
                </button>
              </>
            )}
            {state.messages?.status === 'ok' &&
              [...state.messages.items, ...state.replies].map((m, i) => (
                <p key={i} data-testid="message">
                  {`${m.author}: ${m.text}`}
                </p>
              ))}
          </section>

          {next !== undefined && (
            <button type="button" data-testid="next" onClick={() => openTicket(next)}>
              next
            </button>
          )}
        </section>
      )}
    </main>
  );
}
