// The reference support desk in React 19: one reducer for the tickets (desk.ts), and the view, the filter and the
// reads in the app, which outlives every view, so the filter keeps its text while another view shows. A star and
// a read mark are saves: each shows at once over what the server said, and the tickets are read again when the
// server accepts it.
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { type Ticket, fetchTickets, markRead, setStarred } from './api.js';
import { type Mark, START, reduce, shownTickets } from './desk';
import { TicketView } from './TicketView';

type View = { name: 'inbox' } | { name: 'starred' } | { name: 'ticket'; id: number };

const label = (ticket: Ticket): string => {
  const marks = [ticket.unread ? 'unread' : '', ticket.starred ? 'starred' : ''].filter(Boolean);
  return marks.length === 0 ? ticket.subject : `${ticket.subject} (${marks.join(', ')})`;
};

function Rows(props: {
  tickets: Ticket[];
  empty: string;
  onOpen: (ticket: Ticket) => void;
  onStar: (ticket: Ticket) => void;
}) {
  if (props.tickets.length === 0) return <p>{props.empty}</p>;
  return (
    <ul>
      {props.tickets.map((ticket) => (
        <li key={ticket.id}>
          <span data-testid="ticket" onClick={() => props.onOpen(ticket)}>
            {label(ticket)}
          </span>{' '}
          <button data-testid="star" onClick={() => props.onStar(ticket)}>
            {ticket.starred ? 'unstar' : 'star'}
          </button>
        </li>
      ))}
    </ul>
  );
}

export default function App() {
  const [state, dispatch] = useReducer(reduce, START);
  const [view, setView] = useState<View>({ name: 'inbox' });
  const [filter, setFilter] = useState('');
  const reads = useRef(0);

  const read = useCallback((first: boolean): number => {
    const mine = ++reads.current;
    fetchTickets().then(
      (tickets) => dispatch({ type: 'read', read: mine, tickets }),
      (thrown: Error) => dispatch({ type: 'readFailed', message: thrown.message, first }),
    );
    return mine;
  }, []);

  useEffect(() => {
    read(true);
  }, [read]);

  const save = (mark: Mark, id: number, value: boolean, call: () => Promise<unknown>): void => {
    dispatch({ type: 'change', mark, id, value });
    call().then(
      () => dispatch({ type: 'accepted', mark, id, value, read: read(false) }),
      (thrown: Error) => dispatch({ type: 'declined', mark, id, message: thrown.message }),
    );
  };
  const star = (ticket: Ticket): void =>
    save('starred', ticket.id, !ticket.starred, () => setStarred(ticket.id, !ticket.starred));
  const open = (ticket: Ticket): void => {
    setView({ name: 'ticket', id: ticket.id });
    if (ticket.unread) save('unread', ticket.id, false, () => markRead(ticket.id));
  };

  const tickets = shownTickets(state);
  const unread = tickets.filter((ticket) => ticket.unread).length;
  const starred = tickets.filter((ticket) => ticket.starred);
  const matching = tickets.filter((ticket) => ticket.subject.toLowerCase().includes(filter.toLowerCase()));

  const list = (rows: Ticket[], empty: string) =>
    state.first === 'loading' ? (
      <p>loading tickets</p>
    ) : state.first === 'failed' ? (
      <p>
        tickets error: {state.firstMessage}{' '}
        <button
          data-testid="retry-tickets"
          onClick={() => {
            dispatch({ type: 'retry' });
            read(true);
          }}
        >
          retry
        </button>
      </p>
    ) : (
      <Rows tickets={rows} empty={empty} onOpen={open} onStar={star} />
    );

  const at = view.name === 'ticket' ? tickets.findIndex((ticket) => ticket.id === view.id) : -1;

  return (
    <main>
      <header>
        <p>
          <span data-testid="unread-count">{unread} unread</span>{' '}
          <span data-testid="starred-count">{starred.length} starred</span>
        </p>
        <nav>
          <button data-testid="tab-inbox" onClick={() => setView({ name: 'inbox' })}>
            Inbox
          </button>
          <button data-testid="tab-starred" onClick={() => setView({ name: 'starred' })}>
            Starred
          </button>
          <button
            data-testid="refresh"
            onClick={() => {
              dispatch({ type: 'refresh' });
              read(false);
            }}
          >
            Refresh
          </button>
        </nav>
        <p data-testid="notice">{state.notice}</p>
      </header>
      {view.name === 'inbox' ? (
        <section data-testid="inbox">
          <input data-testid="filter" value={filter} onChange={(event) => setFilter(event.target.value)} />
          {list(matching, 'no tickets')}
        </section>
      ) : view.name === 'starred' ? (
        <section data-testid="starred">{list(starred, 'no starred tickets')}</section>
      ) : at === -1 ? (
        <section data-testid="ticket-view">
          <p>no such ticket</p>
        </section>
      ) : (
        <TicketView key={view.id} ticket={tickets[at]!} next={tickets[at + 1]} onStar={star} onOpen={open} />
      )}
    </main>
  );
}
