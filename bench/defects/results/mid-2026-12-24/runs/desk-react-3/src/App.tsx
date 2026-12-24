import { useEffect, useState, useSyncExternalStore } from 'react';
import { watchReplies, type Ticket } from './api.js';
import { createStore, shownTickets, type Session, type State, type Store } from './store';

function StarButton({ store, ticket }: { store: Store; ticket: Ticket }) {
  return (
    <button type="button" data-testid="star" onClick={() => store.toggleStar(ticket.id)}>
      {ticket.starred ? 'unstar' : 'star'}
    </button>
  );
}

function TicketRow({ store, ticket }: { store: Store; ticket: Ticket }) {
  const marks = [ticket.unread && 'unread', ticket.starred && 'starred'].filter(Boolean).join(', ');
  return (
    <li>
      <button type="button" data-testid="ticket" onClick={() => store.open(ticket.id)}>
        {marks ? `${ticket.subject} (${marks})` : ticket.subject}
      </button>{' '}
      <StarButton store={store} ticket={ticket} />
    </li>
  );
}

function TicketList({ store, state, tickets, empty }: { store: Store; state: State; tickets: Ticket[]; empty: string }) {
  if (state.server === null) {
    if (state.loadError === null) return <p>loading tickets</p>;
    return (
      <div>
        <p>tickets error: {state.loadError}</p>
        <button type="button" data-testid="retry-tickets" onClick={() => store.retryTickets()}>
          retry
        </button>
      </div>
    );
  }
  if (tickets.length === 0) return <p>{empty}</p>;
  return (
    <ul>
      {tickets.map((ticket) => (
        <TicketRow key={ticket.id} store={store} ticket={ticket} />
      ))}
    </ul>
  );
}

function TicketView({ store, session, tickets }: { store: Store; session: Session; tickets: Ticket[] }) {
  const { key, id, messages, error, replies } = session;
  const index = tickets.findIndex((ticket) => ticket.id === id);
  const ticket = tickets[index];
  const next = index < 0 ? undefined : tickets[index + 1];

  useEffect(() => watchReplies(id, (reply) => store.addReply(key, reply)), [store, key, id]);

  return (
    <section data-testid="ticket-view">
      <div>
        <h2 data-testid="subject">{ticket?.subject ?? session.subject}</h2>
        {ticket && <StarButton store={store} ticket={ticket} />}
      </div>
      <div data-testid="messages">
        {error !== null ? (
          <>
            <p>messages error: {error}</p>
            <button type="button" data-testid="retry-messages" onClick={() => store.retryMessages()}>
              retry
            </button>
          </>
        ) : messages === null ? (
          <p>loading messages</p>
        ) : (
          [...messages, ...replies].map((message, position) => (
            <p key={position} data-testid="message">
              {message.author}: {message.text}
            </p>
          ))
        )}
      </div>
      {next && (
        <button type="button" data-testid="next" onClick={() => store.open(next.id)}>
          next
        </button>
      )}
    </section>
  );
}

export default function App() {
  const [store] = useState(createStore);
  const state = useSyncExternalStore(store.subscribe, store.getState);
  useEffect(() => store.start(), [store]);

  const tickets = shownTickets(state);
  const needle = state.filter.toLowerCase();

  return (
    <>
      <header>
        <span data-testid="unread-count">{tickets.filter((ticket) => ticket.unread).length} unread</span>{' '}
        <span data-testid="starred-count">{tickets.filter((ticket) => ticket.starred).length} starred</span>{' '}
        <button type="button" data-testid="tab-inbox" onClick={() => store.show('inbox')}>
          Inbox
        </button>
        <button type="button" data-testid="tab-starred" onClick={() => store.show('starred')}>
          Starred
        </button>
        <button type="button" data-testid="refresh" onClick={() => store.refresh()}>
          refresh
        </button>
        <p data-testid="notice">{state.notice}</p>
      </header>
      {state.view === 'inbox' && (
        <section data-testid="inbox">
          <input
            data-testid="filter"
            aria-label="filter"
            value={state.filter}
            onChange={(event) => store.setFilter(event.target.value)}
          />
          <TicketList
            store={store}
            state={state}
            tickets={tickets.filter((ticket) => ticket.subject.toLowerCase().includes(needle))}
            empty="no tickets"
          />
        </section>
      )}
      {state.view === 'starred' && (
        <section data-testid="starred">
          <TicketList
            store={store}
            state={state}
            tickets={tickets.filter((ticket) => ticket.starred)}
            empty="no starred tickets"
          />
        </section>
      )}
      {state.view === 'ticket' && state.session && (
        <TicketView key={state.session.key} store={store} session={state.session} tickets={tickets} />
      )}
    </>
  );
}
