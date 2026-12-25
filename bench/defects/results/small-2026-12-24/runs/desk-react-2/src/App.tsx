import { type Dispatch, useEffect, useReducer, useRef } from 'react';
import { fetchMessages, fetchTickets, markRead, setStarred, watchReplies } from './api.js';
import type { Message, Ticket } from './api.js';

type Field = 'starred' | 'unread';
const FIELDS: Field[] = ['starred', 'unread'];
type View = 'inbox' | 'starred' | 'ticket';

/** A user's choice for one field of a ticket, shown until the tickets read after its save have arrived */
interface Choice {
  value: boolean;
  /** the save that made this choice */
  save: number;
  /** set once the server has accepted that save: the number of the read that follows it */
  readSeq?: number;
}

type Choices = Partial<Record<number, Partial<Record<Field, Choice>>>>;

interface Open {
  id: number;
  subject: string;
  /** a new number for each opening, so answers for an earlier opening of the same ticket are ignored */
  session: number;
}

type Messages = { status: 'loading' } | { status: 'failed'; message: string } | { status: 'loaded'; list: Message[] };

interface State {
  /** the server's last answer, null until the first one */
  tickets: Ticket[] | null;
  /** the message of a failed read while no answer has come yet */
  loadError: string | null;
  choices: Choices;
  notice: string;
  view: View;
  filter: string;
  open: Open | null;
  messages: Messages;
  replies: Message[];
}

type Action =
  | { type: 'retryLoad' }
  | { type: 'fetched'; seq: number; tickets: Ticket[] }
  | { type: 'fetchFailed'; message: string }
  | { type: 'refresh' }
  | { type: 'view'; view: 'inbox' | 'starred' }
  | { type: 'filter'; text: string }
  | { type: 'open'; open: Open; readSave: number | null }
  | { type: 'messagesLoaded'; session: number; list: Message[] }
  | { type: 'messagesFailed'; session: number; message: string }
  | { type: 'messagesRetry'; session: number }
  | { type: 'reply'; session: number; reply: Message }
  | { type: 'choose'; id: number; field: Field; value: boolean; save: number }
  | { type: 'accepted'; id: number; field: Field; save: number; readSeq: number }
  | { type: 'declined'; id: number; field: Field; save: number; message: string };

const initialState: State = {
  tickets: null,
  loadError: null,
  choices: {},
  notice: '',
  view: 'inbox',
  filter: '',
  open: null,
  messages: { status: 'loading' },
  replies: [],
};

/** Every request gets a number; a read's number says which saves it can have seen */
let counter = 0;
const nextSeq = (): number => {
  counter += 1;
  return counter;
};

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

function withChoice(choices: Choices, id: number, field: Field, choice: Choice | null): Choices {
  const marks = { ...choices[id] };
  if (choice === null) delete marks[field];
  else marks[field] = choice;
  return { ...choices, [id]: marks };
}

/** Drops each choice whose save has been accepted and whose following read has now arrived */
function dropSettled(choices: Choices, seq: number): Choices {
  const kept: Choices = {};
  for (const key of Object.keys(choices)) {
    const id = Number(key);
    const marks = choices[id] ?? {};
    const remaining: Partial<Record<Field, Choice>> = {};
    for (const field of FIELDS) {
      const choice = marks[field];
      if (choice && !(choice.readSeq !== undefined && seq >= choice.readSeq)) remaining[field] = choice;
    }
    kept[id] = remaining;
  }
  return kept;
}

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'retryLoad':
      return { ...state, loadError: null };
    case 'fetched':
      return {
        ...state,
        tickets: action.tickets,
        loadError: null,
        choices: dropSettled(state.choices, action.seq),
      };
    case 'fetchFailed':
      return state.tickets === null
        ? { ...state, loadError: action.message }
        : { ...state, notice: `could not refresh: ${action.message}` };
    case 'refresh':
      return { ...state, notice: '' };
    case 'view':
      return { ...state, view: action.view };
    case 'filter':
      return { ...state, filter: action.text };
    case 'open':
      return {
        ...state,
        view: 'ticket',
        open: action.open,
        messages: { status: 'loading' },
        replies: [],
        choices:
          action.readSave === null
            ? state.choices
            : withChoice(state.choices, action.open.id, 'unread', { value: false, save: action.readSave }),
      };
    case 'messagesLoaded':
      return state.open?.session === action.session
        ? { ...state, messages: { status: 'loaded', list: action.list } }
        : state;
    case 'messagesFailed':
      return state.open?.session === action.session
        ? { ...state, messages: { status: 'failed', message: action.message } }
        : state;
    case 'messagesRetry':
      return state.open?.session === action.session ? { ...state, messages: { status: 'loading' } } : state;
    case 'reply':
      return state.open?.session === action.session ? { ...state, replies: [...state.replies, action.reply] } : state;
    case 'choose':
      return {
        ...state,
        notice: '',
        choices: withChoice(state.choices, action.id, action.field, { value: action.value, save: action.save }),
      };
    case 'accepted': {
      const current = state.choices[action.id]?.[action.field];
      if (current === undefined || current.save !== action.save) return state;
      return {
        ...state,
        choices: withChoice(state.choices, action.id, action.field, { ...current, readSeq: action.readSeq }),
      };
    }
    case 'declined': {
      const label = action.field === 'starred' ? 'could not save star' : 'could not mark read';
      const current = state.choices[action.id]?.[action.field];
      const choices =
        current !== undefined && current.save === action.save
          ? withChoice(state.choices, action.id, action.field, null)
          : state.choices;
      return { ...state, choices, notice: `${label}: ${action.message}` };
    }
  }
}

/** The tickets as the page shows them: the server's answer with the user's choices on top */
function shownTickets(state: State): Ticket[] {
  return (state.tickets ?? []).map((ticket) => {
    const marks = state.choices[ticket.id];
    return {
      ...ticket,
      starred: marks?.starred?.value ?? ticket.starred,
      unread: marks?.unread?.value ?? ticket.unread,
    };
  });
}

function readTickets(dispatch: Dispatch<Action>, seq: number): void {
  fetchTickets().then(
    (tickets) => dispatch({ type: 'fetched', seq, tickets }),
    (error: unknown) => dispatch({ type: 'fetchFailed', message: messageOf(error) }),
  );
}

function readMessages(dispatch: Dispatch<Action>, id: number, session: number): void {
  fetchMessages(id).then(
    (list) => dispatch({ type: 'messagesLoaded', session, list }),
    (error: unknown) => dispatch({ type: 'messagesFailed', session, message: messageOf(error) }),
  );
}

/** Once the server accepts a save, the tickets are read again; a declined save puts the server's value back */
function settle(dispatch: Dispatch<Action>, id: number, field: Field, save: number, request: Promise<unknown>): void {
  request.then(
    () => {
      const readSeq = nextSeq();
      dispatch({ type: 'accepted', id, field, save, readSeq });
      readTickets(dispatch, readSeq);
    },
    (error: unknown) => dispatch({ type: 'declined', id, field, save, message: messageOf(error) }),
  );
}

function TicketsStatus({ error, onRetry }: { error: string | null; onRetry: () => void }) {
  if (error === null) return <p>loading tickets</p>;
  return (
    <>
      <p>tickets error: {error}</p>
      <button type="button" data-testid="retry-tickets" onClick={onRetry}>
        retry
      </button>
    </>
  );
}

function TicketRow({
  ticket,
  onOpen,
  onStar,
}: {
  ticket: Ticket;
  onOpen: (ticket: Ticket) => void;
  onStar: (ticket: Ticket) => void;
}) {
  let marks = '';
  if (ticket.unread && ticket.starred) marks = ' (unread, starred)';
  else if (ticket.unread) marks = ' (unread)';
  else if (ticket.starred) marks = ' (starred)';
  return (
    <li>
      <button type="button" data-testid="ticket" onClick={() => onOpen(ticket)}>
        {ticket.subject}
        {marks}
      </button>
      <button type="button" data-testid="star" onClick={() => onStar(ticket)}>
        {ticket.starred ? 'unstar' : 'star'}
      </button>
    </li>
  );
}

export default function App() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const started = useRef(false);

  // StrictMode runs effects twice; the guard keeps the page's first read to one request
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    readTickets(dispatch, nextSeq());
  }, []);

  const { view, open } = state;
  // The feed of the ticket on show: open while the ticket view shows a ticket, closed when it is left
  useEffect(() => {
    if (view !== 'ticket' || open === null) return;
    const { id, session } = open;
    return watchReplies(id, (reply) => dispatch({ type: 'reply', session, reply }));
  }, [view, open]);

  const shown = shownTickets(state);
  const unreadCount = shown.filter((ticket) => ticket.unread).length;
  const starredCount = shown.filter((ticket) => ticket.starred).length;
  const needle = state.filter.toLowerCase();
  const inboxRows = shown.filter((ticket) => ticket.subject.toLowerCase().includes(needle));
  const starredRows = shown.filter((ticket) => ticket.starred);

  const refresh = () => {
    dispatch({ type: 'refresh' });
    readTickets(dispatch, nextSeq());
  };

  const retryTickets = () => {
    dispatch({ type: 'retryLoad' });
    readTickets(dispatch, nextSeq());
  };

  const star = (ticket: Ticket) => {
    const save = nextSeq();
    const value = !ticket.starred;
    dispatch({ type: 'choose', id: ticket.id, field: 'starred', value, save });
    settle(dispatch, ticket.id, 'starred', save, setStarred(ticket.id, value));
  };

  const openTicket = (ticket: Ticket) => {
    const session = nextSeq();
    const readSave = ticket.unread ? nextSeq() : null;
    dispatch({ type: 'open', open: { id: ticket.id, subject: ticket.subject, session }, readSave });
    readMessages(dispatch, ticket.id, session);
    if (readSave !== null) settle(dispatch, ticket.id, 'unread', readSave, markRead(ticket.id));
  };

  const retryMessages = (current: Open) => {
    dispatch({ type: 'messagesRetry', session: current.session });
    readMessages(dispatch, current.id, current.session);
  };

  const index = state.open === null ? -1 : shown.findIndex((ticket) => ticket.id === state.open?.id);
  const after = index >= 0 && index + 1 < shown.length ? shown[index + 1] : undefined;
  const current = state.open === null ? undefined : shown.find((ticket) => ticket.id === state.open?.id);

  return (
    <>
      <header>
        <span data-testid="unread-count">{unreadCount} unread</span>{' '}
        <span data-testid="starred-count">{starredCount} starred</span>{' '}
        <button type="button" data-testid="tab-inbox" onClick={() => dispatch({ type: 'view', view: 'inbox' })}>
          Inbox
        </button>{' '}
        <button type="button" data-testid="tab-starred" onClick={() => dispatch({ type: 'view', view: 'starred' })}>
          Starred
        </button>{' '}
        <button type="button" data-testid="refresh" onClick={refresh}>
          Refresh
        </button>
        <p data-testid="notice">{state.notice}</p>
      </header>

      {state.view === 'inbox' && (
        <section data-testid="inbox">
          <input
            type="text"
            data-testid="filter"
            value={state.filter}
            onChange={(event) => dispatch({ type: 'filter', text: event.target.value })}
          />
          {state.tickets === null && <TicketsStatus error={state.loadError} onRetry={retryTickets} />}
          {state.tickets !== null && inboxRows.length === 0 && <p>no tickets</p>}
          <ul>
            {inboxRows.map((ticket) => (
              <TicketRow key={ticket.id} ticket={ticket} onOpen={openTicket} onStar={star} />
            ))}
          </ul>
        </section>
      )}

      {state.view === 'starred' && (
        <section data-testid="starred">
          {state.tickets === null && <TicketsStatus error={state.loadError} onRetry={retryTickets} />}
          {state.tickets !== null && starredRows.length === 0 && <p>no starred tickets</p>}
          <ul>
            {starredRows.map((ticket) => (
              <TicketRow key={ticket.id} ticket={ticket} onOpen={openTicket} onStar={star} />
            ))}
          </ul>
        </section>
      )}

      {state.view === 'ticket' && state.open !== null && (
        <section data-testid="ticket-view">
          <div>
            <span data-testid="subject">{state.open.subject}</span>{' '}
            {current !== undefined && (
              <button type="button" data-testid="star" onClick={() => star(current)}>
                {current.starred ? 'unstar' : 'star'}
              </button>
            )}
          </div>
          <section data-testid="messages">
            {state.messages.status === 'loading' && <p>loading messages</p>}
            {state.messages.status === 'failed' && (
              <>
                <p>messages error: {state.messages.message}</p>
                <button
                  type="button"
                  data-testid="retry-messages"
                  onClick={() => state.open && retryMessages(state.open)}
                >
                  retry
                </button>
              </>
            )}
            {state.messages.status === 'loaded' && (
              <ul>
                {[...state.messages.list, ...state.replies].map((message, position) => (
                  <li key={position} data-testid="message">
                    {message.author}: {message.text}
                  </li>
                ))}
              </ul>
            )}
          </section>
          {after !== undefined && (
            <button type="button" data-testid="next" onClick={() => openTicket(after)}>
              next
            </button>
          )}
        </section>
      )}
    </>
  );
}
