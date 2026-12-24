import { useEffect, useState, useSyncExternalStore } from 'react';
import type { Ticket } from './api.js';
import { createStore, shownTickets } from './store';
import type { State, Store, Thread } from './store';

function label(ticket: Ticket) {
  const marks = [ticket.unread && 'unread', ticket.starred && 'starred'].filter(Boolean);
  return marks.length ? `${ticket.subject} (${marks.join(', ')})` : ticket.subject;
}

function StarButton({ ticket, store }: { ticket: Ticket; store: Store }) {
  return (
    <button type="button" data-testid="star" onClick={() => store.toggleStar(ticket.id)}>
      {ticket.starred ? 'unstar' : 'star'}
    </button>
  );
}

function Rows({ tickets, empty, store }: { tickets: Ticket[]; empty: string; store: Store }) {
  if (tickets.length === 0) return <p>{empty}</p>;
  return (
    <ul>
      {tickets.map((ticket) => (
        <li key={ticket.id}>
          <button type="button" data-testid="ticket" onClick={() => store.open(ticket.id)}>
            {label(ticket)}
          </button>
          <StarButton ticket={ticket} store={store} />
        </li>
      ))}
    </ul>
  );
}

function NotLoaded({ state, store }: { state: State; store: Store }) {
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

type ViewProps = { thread: Thread; tickets: Ticket[]; store: Store };

function TicketView({ thread, tickets, store }: ViewProps) {
  const index = tickets.findIndex((t) => t.id === thread.id);
  const ticket = tickets[index];
  const next = index >= 0 ? tickets[index + 1] : undefined;
  return (
    <section data-testid="ticket-view">
      {ticket && (
        <div>
          <h2 data-testid="subject">{ticket.subject}</h2>
          <StarButton ticket={ticket} store={store} />
        </div>
      )}
      <div data-testid="messages">
        {thread.error !== null ? (
          <div>
            <p>messages error: {thread.error}</p>
            <button type="button" data-testid="retry-messages" onClick={() => store.retryMessages()}>
              retry
            </button>
          </div>
        ) : thread.messages === null ? (
          <p>loading messages</p>
        ) : (
          [...thread.messages, ...thread.replies].map((message, i) => (
            <p key={i} data-testid="message">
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
  const [filter, setFilter] = useState('');

  useEffect(() => {
    store.start();
    return () => store.dispose();
  }, [store]);

  const tickets = shownTickets(state);
  const all = tickets ?? [];
  const needle = filter.toLowerCase();

  return (
    <main>
      <header>
        <span data-testid="unread-count">{`${all.filter((t) => t.unread).length} unread`}</span>{' '}
        <span data-testid="starred-count">{`${all.filter((t) => t.starred).length} starred`}</span>
        <nav>
          <button type="button" data-testid="tab-inbox" onClick={() => store.showTab('inbox')}>
            Inbox
          </button>
          <button type="button" data-testid="tab-starred" onClick={() => store.showTab('starred')}>
            Starred
          </button>
          <button type="button" data-testid="refresh" onClick={() => store.refresh()}>
            refresh
          </button>
        </nav>
        <p data-testid="notice">{state.notice}</p>
      </header>
      {state.view === 'inbox' && (
        <section data-testid="inbox">
          <input
            data-testid="filter"
            aria-label="filter"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          />
          {tickets ? (
            <Rows
              tickets={tickets.filter((t) => t.subject.toLowerCase().includes(needle))}
              empty="no tickets"
              store={store}
            />
          ) : (
            <NotLoaded state={state} store={store} />
          )}
        </section>
      )}
      {state.view === 'starred' && (
        <section data-testid="starred">
          {tickets ? (
            <Rows tickets={tickets.filter((t) => t.starred)} empty="no starred tickets" store={store} />
          ) : (
            <NotLoaded state={state} store={store} />
          )}
        </section>
      )}
      {state.view === 'ticket' && state.thread && (
        <TicketView thread={state.thread} tickets={all} store={store} />
      )}
    </main>
  );
}
