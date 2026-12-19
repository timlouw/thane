// The naive support desk: what a first try gives. It passes the checker and the visible tests, and has the defects
// the hidden tests look for: every answer from the server is shown when it arrives (a read's over a star still being
// saved, and the messages of a ticket left over the one open, or over the replies that came first), the feed is
// opened when a ticket is opened and closed only when a tab is clicked, a retry of the messages leaves the error up
// until the answer, and the filter is state of the inbox, which goes when another view shows.
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { type Message, type Ticket, fetchMessages, fetchTickets, markRead, setStarred, watchReplies } from './api.js';

const label = (ticket: Ticket): string => {
  const marks = [ticket.unread ? 'unread' : '', ticket.starred ? 'starred' : ''].filter(Boolean);
  return marks.length === 0 ? ticket.subject : `${ticket.subject} (${marks.join(', ')})`;
};

function Rows(props: { tickets: Ticket[]; onOpen: (ticket: Ticket) => void; onStar: (ticket: Ticket) => void }) {
  return (
    <ul>
      {props.tickets.map((ticket) => (
        <li key={ticket.id}>
          <span data-testid="ticket" onClick={() => props.onOpen(ticket)}>
            {label(ticket)}
          </span>
          <button data-testid="star" onClick={() => props.onStar(ticket)}>
            {ticket.starred ? 'unstar' : 'star'}
          </button>
        </li>
      ))}
    </ul>
  );
}

function Inbox(props: {
  tickets: Ticket[];
  status: ReactNode;
  onOpen: (ticket: Ticket) => void;
  onStar: (ticket: Ticket) => void;
}) {
  const [filter, setFilter] = useState('');
  const shown = props.tickets.filter((ticket) => ticket.subject.toLowerCase().includes(filter.toLowerCase()));
  return (
    <section data-testid="inbox">
      <input data-testid="filter" value={filter} onChange={(event) => setFilter(event.target.value)} />
      {props.status ??
        (shown.length === 0 ? <p>no tickets</p> : <Rows tickets={shown} onOpen={props.onOpen} onStar={props.onStar} />)}
    </section>
  );
}

export default function App() {
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [view, setView] = useState<'inbox' | 'starred' | 'ticket'>('inbox');
  const [openId, setOpenId] = useState<number | null>(null);
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [messagesError, setMessagesError] = useState<string | null>(null);
  const feed = useRef<(() => void) | null>(null);

  useEffect(() => {
    fetchTickets()
      .then(setTickets)
      .catch((thrown: Error) => setLoadError(thrown.message));
  }, []);

  const reload = () => {
    fetchTickets()
      .then(setTickets)
      .catch((thrown: Error) => setNotice(`could not refresh: ${thrown.message}`));
  };

  const update = (id: number, change: Partial<Ticket>) =>
    setTickets((all) => (all ?? []).map((ticket) => (ticket.id === id ? { ...ticket, ...change } : ticket)));

  const star = async (ticket: Ticket) => {
    setNotice('');
    update(ticket.id, { starred: !ticket.starred });
    try {
      await setStarred(ticket.id, !ticket.starred);
      reload();
    } catch (thrown) {
      update(ticket.id, { starred: ticket.starred });
      setNotice(`could not save star: ${(thrown as Error).message}`);
    }
  };

  const loadMessages = (id: number) => {
    fetchMessages(id)
      .then((loaded) => {
        setMessages(loaded);
        setMessagesError(null);
      })
      .catch((thrown: Error) => setMessagesError(thrown.message));
  };

  const open = async (ticket: Ticket) => {
    setView('ticket');
    setOpenId(ticket.id);
    setMessages(null);
    setMessagesError(null);
    loadMessages(ticket.id);
    feed.current = watchReplies(ticket.id, (reply) => setMessages((shown) => [...(shown ?? []), reply]));
    if (ticket.unread) {
      update(ticket.id, { unread: false });
      try {
        await markRead(ticket.id);
        reload();
      } catch (thrown) {
        update(ticket.id, { unread: true });
        setNotice(`could not mark read: ${(thrown as Error).message}`);
      }
    }
  };

  const tab = (name: 'inbox' | 'starred') => {
    feed.current?.();
    feed.current = null;
    setView(name);
  };

  const all = tickets ?? [];
  const starred = all.filter((ticket) => ticket.starred);
  const index = all.findIndex((ticket) => ticket.id === openId);
  const ticket = all[index];
  const next = all[index + 1];

  const list =
    loadError !== null ? (
      <p>
        tickets error: {loadError}
        <button
          data-testid="retry-tickets"
          onClick={() =>
            fetchTickets()
              .then((loaded) => {
                setTickets(loaded);
                setLoadError(null);
              })
              .catch((thrown: Error) => setLoadError(thrown.message))
          }
        >
          retry
        </button>
      </p>
    ) : tickets === null ? (
      <p>loading tickets</p>
    ) : null;

  return (
    <main>
      <header>
        <span data-testid="unread-count">{all.filter((t) => t.unread).length} unread</span>
        <span data-testid="starred-count">{starred.length} starred</span>
        <button data-testid="tab-inbox" onClick={() => tab('inbox')}>
          Inbox
        </button>
        <button data-testid="tab-starred" onClick={() => tab('starred')}>
          Starred
        </button>
        <button
          data-testid="refresh"
          onClick={() => {
            setNotice('');
            reload();
          }}
        >
          Refresh
        </button>
        <p data-testid="notice">{notice}</p>
      </header>
      {view === 'inbox' && <Inbox tickets={all} status={list} onOpen={open} onStar={star} />}
      {view === 'starred' && (
        <section data-testid="starred">
          {list ??
            (starred.length === 0 ? <p>no starred tickets</p> : <Rows tickets={starred} onOpen={open} onStar={star} />)}
        </section>
      )}
      {view === 'ticket' && ticket && (
        <section data-testid="ticket-view">
          <h2>
            <span data-testid="subject">{ticket.subject}</span>
            <button data-testid="star" onClick={() => star(ticket)}>
              {ticket.starred ? 'unstar' : 'star'}
            </button>
          </h2>
          <div data-testid="messages">
            {messagesError !== null ? (
              <p>
                messages error: {messagesError}
                <button data-testid="retry-messages" onClick={() => loadMessages(ticket.id)}>
                  retry
                </button>
              </p>
            ) : messages === null ? (
              <p>loading messages</p>
            ) : (
              <ul>
                {messages.map((message) => (
                  <li key={message.id} data-testid="message">
                    {message.author}: {message.text}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {next && (
            <button data-testid="next" onClick={() => open(next)}>
              next
            </button>
          )}
        </section>
      )}
    </main>
  );
}
