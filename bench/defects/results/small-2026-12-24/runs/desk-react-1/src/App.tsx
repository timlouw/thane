import { useCallback, useEffect, useReducer, useRef } from 'react';
import { fetchMessages, fetchTickets, markRead, setStarred, watchReplies } from './api.js';
import type { Message, Ticket } from './api.js';

type Field = 'starred' | 'unread';

/** The latest user choice for one field of one ticket, with its saves still in the air */
type Entry = {
  id: number;
  field: Field;
  value: boolean;
  /** issue number of the choice */
  seq: number;
  /** saves of this field not yet answered */
  inflight: number;
  /** issue number of the latest accepted save: a read issued after it reflects the save */
  acceptedAt: number;
};

type Loaded = { status: 'loading' } | { status: 'ok'; list: Message[] } | { status: 'error'; message: string };

type View =
  | { kind: 'inbox' }
  | { kind: 'starred' }
  | {
      kind: 'ticket';
      id: number;
      /** unique per opening: the feed of an earlier opening cannot reach a later one */
      token: number;
      /** unique per asking of the messages */
      attempt: number;
      messages: Loaded;
      replies: Message[];
    };

type State = {
  /** the last answer of fetchTickets, null until the first one */
  tickets: Ticket[] | null;
  /** issue number of the answer (or failure) applied last: older answers are dropped */
  applied: number;
  /** failure of the first load, while there are no tickets */
  loadError: string | null;
  notice: string;
  entries: Entry[];
  filter: string;
  view: View;
};

type Action =
  | { type: 'loadStart'; clearNotice: boolean }
  | { type: 'ticketsOk'; seq: number; list: Ticket[] }
  | { type: 'ticketsFail'; seq: number; message: string }
  | { type: 'choose'; id: number; field: Field; value: boolean; seq: number; clearNotice: boolean }
  | { type: 'saved'; id: number; field: Field; at: number }
  | { type: 'declined'; id: number; field: Field; seq: number; message: string }
  | { type: 'show'; view: 'inbox' | 'starred' }
  | { type: 'open'; id: number; token: number }
  | { type: 'asking'; attempt: number }
  | { type: 'messages'; id: number; attempt: number; result: Loaded }
  | { type: 'reply'; id: number; token: number; reply: Message }
  | { type: 'filter'; value: string };

const INITIAL: State = {
  tickets: null,
  applied: 0,
  loadError: null,
  notice: '',
  entries: [],
  filter: '',
  view: { kind: 'inbox' },
};

function withEntry(
  entries: Entry[],
  id: number,
  field: Field,
  change: (old: Entry | undefined) => Entry | undefined,
): Entry[] {
  const old = entries.find((e) => e.id === id && e.field === field);
  const rest = entries.filter((e) => e !== old);
  const next = change(old);
  return next ? [...rest, next] : rest;
}

function reduce(state: State, action: Action): State {
  switch (action.type) {
    case 'loadStart':
      return {
        ...state,
        loadError: state.tickets === null ? null : state.loadError,
        notice: action.clearNotice ? '' : state.notice,
      };

    case 'ticketsOk': {
      if (action.seq < state.applied) return state;
      return {
        ...state,
        tickets: action.list,
        applied: action.seq,
        loadError: null,
        // a read issued after the latest accepted save shows it, so the choice is no longer needed
        entries: state.entries.filter((e) => !(e.inflight === 0 && action.seq > e.acceptedAt)),
      };
    }

    case 'ticketsFail': {
      if (action.seq < state.applied) return state;
      if (state.tickets === null) {
        return { ...state, applied: action.seq, loadError: action.message };
      }
      return { ...state, applied: action.seq, notice: `could not refresh: ${action.message}` };
    }

    case 'choose':
      return {
        ...state,
        notice: action.clearNotice ? '' : state.notice,
        entries: withEntry(state.entries, action.id, action.field, (old) => ({
          id: action.id,
          field: action.field,
          value: action.value,
          seq: action.seq,
          inflight: (old?.inflight ?? 0) + 1,
          acceptedAt: old?.acceptedAt ?? 0,
        })),
      };

    case 'saved':
      return {
        ...state,
        entries: withEntry(state.entries, action.id, action.field, (old) =>
          old ? { ...old, inflight: old.inflight - 1, acceptedAt: action.at } : undefined,
        ),
      };

    case 'declined': {
      const label = action.field === 'starred' ? 'could not save star' : 'could not mark read';
      return {
        ...state,
        notice: `${label}: ${action.message}`,
        // the ticket goes back to what the server last gave, unless a later choice is still being saved
        entries: withEntry(state.entries, action.id, action.field, (old) =>
          old && old.seq !== action.seq ? { ...old, inflight: old.inflight - 1 } : undefined,
        ),
      };
    }

    case 'show':
      return { ...state, view: { kind: action.view } };

    case 'open':
      return {
        ...state,
        view: {
          kind: 'ticket',
          id: action.id,
          token: action.token,
          attempt: action.token,
          messages: { status: 'loading' },
          replies: [],
        },
      };

    case 'asking':
      if (state.view.kind !== 'ticket') return state;
      return { ...state, view: { ...state.view, attempt: action.attempt, messages: { status: 'loading' } } };

    case 'messages':
      if (state.view.kind !== 'ticket' || state.view.id !== action.id || state.view.attempt !== action.attempt) {
        return state;
      }
      return { ...state, view: { ...state.view, messages: action.result } };

    case 'reply':
      if (state.view.kind !== 'ticket' || state.view.id !== action.id || state.view.token !== action.token) {
        return state;
      }
      return { ...state, view: { ...state.view, replies: [...state.view.replies, action.reply] } };

    case 'filter':
      return { ...state, filter: action.value };
  }
}

/** the tickets with the user's choices shown over the last server answer */
function shownTickets(state: State): Ticket[] {
  return (state.tickets ?? []).map((t) => {
    const star = state.entries.find((e) => e.id === t.id && e.field === 'starred');
    const unread = state.entries.find((e) => e.id === t.id && e.field === 'unread');
    return { ...t, starred: star ? star.value : t.starred, unread: unread ? unread.value : t.unread };
  });
}

function labelOf(t: Ticket): string {
  const marks: string[] = [];
  if (t.unread) marks.push('unread');
  if (t.starred) marks.push('starred');
  return marks.length > 0 ? `${t.subject} (${marks.join(', ')})` : t.subject;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export default function App() {
  const [state, dispatch] = useReducer(reduce, INITIAL);
  const counter = useRef(0);
  const feedRef = useRef<(() => void) | undefined>(undefined);
  const started = useRef(false);

  const tick = useCallback(() => {
    counter.current += 1;
    return counter.current;
  }, []);

  const load = useCallback(
    (clearNotice: boolean) => {
      const seq = tick();
      dispatch({ type: 'loadStart', clearNotice });
      fetchTickets().then(
        (list) => dispatch({ type: 'ticketsOk', seq, list }),
        (error: unknown) => dispatch({ type: 'ticketsFail', seq, message: messageOf(error) }),
      );
    },
    [tick],
  );

  // StrictMode runs effects twice on mount: the guard keeps the first load to one request
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    load(false);
  }, [load]);

  // closes the feed if the page goes away while a ticket is open
  useEffect(() => {
    const owner = feedRef;
    return () => {
      owner.current?.();
    };
  }, []);

  const shown = shownTickets(state);
  const starredRows = shown.filter((t) => t.starred);
  const unreadCount = shown.filter((t) => t.unread).length;
  const view = state.view;

  const closeFeed = () => {
    feedRef.current?.();
    feedRef.current = undefined;
  };

  const askMessages = (id: number, attempt: number) => {
    fetchMessages(id).then(
      (list) => dispatch({ type: 'messages', id, attempt, result: { status: 'ok', list } }),
      (error: unknown) =>
        dispatch({ type: 'messages', id, attempt, result: { status: 'error', message: messageOf(error) } }),
    );
  };

  const markAsRead = (id: number) => {
    const seq = tick();
    dispatch({ type: 'choose', id, field: 'unread', value: false, seq, clearNotice: false });
    markRead(id).then(
      () => {
        dispatch({ type: 'saved', id, field: 'unread', at: tick() });
        load(false);
      },
      (error: unknown) =>
        dispatch({ type: 'declined', id, field: 'unread', seq, message: messageOf(error) }),
    );
  };

  const toggleStar = (t: Ticket) => {
    const value = !t.starred;
    const seq = tick();
    dispatch({ type: 'choose', id: t.id, field: 'starred', value, seq, clearNotice: true });
    setStarred(t.id, value).then(
      () => {
        dispatch({ type: 'saved', id: t.id, field: 'starred', at: tick() });
        load(false);
      },
      (error: unknown) =>
        dispatch({ type: 'declined', id: t.id, field: 'starred', seq, message: messageOf(error) }),
    );
  };

  const openTicket = (id: number) => {
    closeFeed();
    const token = tick();
    dispatch({ type: 'open', id, token });
    askMessages(id, token);
    feedRef.current = watchReplies(id, (reply) => dispatch({ type: 'reply', id, token, reply }));
    const ticket = shown.find((t) => t.id === id);
    if (ticket?.unread) markAsRead(id);
  };

  const retryMessages = (id: number) => {
    const attempt = tick();
    dispatch({ type: 'asking', attempt });
    askMessages(id, attempt);
  };

  const show = (next: 'inbox' | 'starred') => {
    closeFeed();
    dispatch({ type: 'show', view: next });
  };

  const listBody = (rows: Ticket[], empty: string) => {
    if (state.tickets === null) {
      if (state.loadError === null) return <p>loading tickets</p>;
      return (
        <>
          <p>{`tickets error: ${state.loadError}`}</p>
          <button data-testid="retry-tickets" onClick={() => load(false)}>
            Retry
          </button>
        </>
      );
    }
    if (rows.length === 0) return <p>{empty}</p>;
    return (
      <ul>
        {rows.map((t) => (
          <li key={t.id}>
            <button data-testid="ticket" onClick={() => openTicket(t.id)}>
              {labelOf(t)}
            </button>
            <button data-testid="star" onClick={() => toggleStar(t)}>
              {t.starred ? 'unstar' : 'star'}
            </button>
          </li>
        ))}
      </ul>
    );
  };

  const list = state.tickets ?? [];
  const currentId = view.kind === 'ticket' ? view.id : -1;
  const currentIndex = list.findIndex((t) => t.id === currentId);
  const nextTicket = currentIndex >= 0 ? list[currentIndex + 1] : undefined;
  const current = shown.find((t) => t.id === currentId);

  return (
    <main>
      <header>
        <span data-testid="unread-count">{`${unreadCount} unread`}</span>
        <span data-testid="starred-count">{`${starredRows.length} starred`}</span>
        <button data-testid="tab-inbox" onClick={() => show('inbox')}>
          Inbox
        </button>
        <button data-testid="tab-starred" onClick={() => show('starred')}>
          Starred
        </button>
        <button data-testid="refresh" onClick={() => load(true)}>
          Refresh
        </button>
        <p data-testid="notice">{state.notice}</p>
      </header>

      {view.kind === 'inbox' && (
        <section data-testid="inbox">
          <input
            data-testid="filter"
            value={state.filter}
            onChange={(e) => dispatch({ type: 'filter', value: e.target.value })}
          />
          {listBody(
            shown.filter((t) => t.subject.toLowerCase().includes(state.filter.toLowerCase())),
            'no tickets',
          )}
        </section>
      )}

      {view.kind === 'starred' && (
        <section data-testid="starred">{listBody(starredRows, 'no starred tickets')}</section>
      )}

      {view.kind === 'ticket' && (
        <section data-testid="ticket-view">
          <h2 data-testid="subject">{current?.subject ?? ''}</h2>
          <button
            data-testid="star"
            onClick={() => {
              if (current) toggleStar(current);
            }}
          >
            {current?.starred ? 'unstar' : 'star'}
          </button>
          <div data-testid="messages">
            {view.messages.status === 'loading' && 'loading messages'}
            {view.messages.status === 'error' && `messages error: ${view.messages.message}`}
            {view.messages.status === 'ok' && (
              <ul>
                {[...view.messages.list, ...view.replies].map((m, i) => (
                  <li key={i} data-testid="message">
                    {`${m.author}: ${m.text}`}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {view.messages.status === 'error' && (
            <button data-testid="retry-messages" onClick={() => retryMessages(view.id)}>
              Retry
            </button>
          )}
          {nextTicket && (
            <button data-testid="next" onClick={() => openTicket(nextTicket.id)}>
              Next
            </button>
          )}
        </section>
      )}
    </main>
  );
}
