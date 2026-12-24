import { useEffect, useState, useSyncExternalStore } from 'react';
import { watchReplies, type Ticket } from './api.js';
import { createStore, type Session, type Store } from './store';

function StarButton({ store, ticket }: { store: Store; ticket: Ticket }) {
  return (
    <button type="button" data-testid="star" onClick={() => store.toggleStar(ticket.id)}>
      {ticket.starred ? 'unstar' : 'star'}
    </button>
  );
}

function label({ subject, unread, starred }: Ticket): string {
  const marks = [unread && 'unread', starred && 'starred'].filter(Boolean).join(', ');
  return marks ? `${subject} (${marks})` : subject;
}

function Rows({ store, tickets, empty }: { store: Store; tickets: Ticket[]; empty: string }) {
  if (tickets.length === 0) return <p>{empty}</p>;
  return (
    <ul>
      {tickets.map((ticket) => (
        <li key={ticket.id}>
          <button type="button" data-testid="ticket" onClick={() => store.open(ticket.id)}>
            {label(ticket)}
          </button>
          <StarButton store={store} ticket={ticket} />
        </li>
      ))}
    </ul>
  );
}

function Unloaded({ store, error }: { store: Store; error: string | null }) {
  if (error === null) return <p>loading tickets</p>;
  return (
    <div>
      <p>tickets error: {error}</p>
      <button type="button" data-testid="retry-tickets" onClick={() => store.retryTickets()}>
        retry
      </button>
    </div>
  );
}

type TicketViewProps = { store: Store; session: Session; tickets: Ticket[] };

function TicketView({ store, session, tickets }: TicketViewProps) {
  const { key, id, messages, error, replies } = session;
  const index = tickets.findIndex((t) => t.id === id);
  const ticket = tickets[index];
  const next = index >= 0 ? tickets[index + 1] : undefined;

  // One feed for each opening of a ticket, closed when it is left
  useEffect(() => watchReplies(id, (reply) => store.reply(key, reply)), [store, key, id]);

  return (
    <section data-testid="ticket-view">
      {ticket && (
        <div>
          <h2 data-testid="subject">{ticket.subject}</h2>
          <StarButton store={store} ticket={ticket} />
        </div>
      )}
      <div data-testid="messages">
        {messages ? (
          [...messages, ...replies].map((message, i) => (
            <p key={i} data-testid="message">
              {message.author}: {message.text}
            </p>
          ))
        ) : error === null ? (
          <p>loading messages</p>
        ) : (
          <div>
            <p>messages error: {error}</p>
            <button type="button" data-testid="retry-messages" onClick={() => store.retryMessages()}>
              retry
            </button>
          </div>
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
  const { tickets, loadError, notice, view, session } = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const [filter, setFilter] = useState('');

  useEffect(() => store.start(), [store]);

  const all = tickets ?? [];
  const wanted = filter.toLowerCase();

  return (
    <main>
      <header>
        <span data-testid="unread-count">{all.filter((t) => t.unread).length} unread</span>{' '}
        <span data-testid="starred-count">{all.filter((t) => t.starred).length} starred</span>
        <button type="button" data-testid="tab-inbox" onClick={() => store.show('inbox')}>
          Inbox
        </button>
        <button type="button" data-testid="tab-starred" onClick={() => store.show('starred')}>
          Starred
        </button>
        <button type="button" data-testid="refresh" onClick={() => store.refresh()}>
          refresh
        </button>
        <p data-testid="notice">{notice}</p>
      </header>
      {view === 'inbox' && (
        <section data-testid="inbox">
          <input
            data-testid="filter"
            aria-label="filter"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          />
          {tickets ? (
            <Rows
              store={store}
              tickets={tickets.filter((t) => t.subject.toLowerCase().includes(wanted))}
              empty="no tickets"
            />
          ) : (
            <Unloaded store={store} error={loadError} />
          )}
        </section>
      )}
      {view === 'starred' && (
        <section data-testid="starred">
          {tickets ? (
            <Rows store={store} tickets={tickets.filter((t) => t.starred)} empty="no starred tickets" />
          ) : (
            <Unloaded store={store} error={loadError} />
          )}
        </section>
      )}
      {view === 'ticket' && session && <TicketView store={store} session={session} tickets={all} />}
    </main>
  );
}
