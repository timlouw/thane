// The Ticket view. The app mounts it with the ticket's id as its key, so each ticket opened gets a view of its own
// and nothing of the one before is kept. Its messages are an effect of the ticket and the attempt, and its feed an
// effect of the ticket: the cleanup closes the feed, so a feed is open exactly while the view shows its ticket.
import { useEffect, useState } from 'react';
import { type Message, type Ticket, fetchMessages, watchReplies } from './api.js';

type Answer = { of: number; messages: Message[] } | { of: number; message: string };

export function TicketView(props: {
  ticket: Ticket;
  next: Ticket | undefined;
  onStar: (ticket: Ticket) => void;
  onOpen: (ticket: Ticket) => void;
}) {
  const { ticket, next, onStar, onOpen } = props;
  const id = ticket.id;
  const [attempt, setAttempt] = useState(0);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [replies, setReplies] = useState<Message[]>([]);

  useEffect(() => {
    let current = true;
    fetchMessages(id).then(
      (messages) => {
        if (current) setAnswer({ of: attempt, messages });
      },
      (thrown: Error) => {
        if (current) setAnswer({ of: attempt, message: thrown.message });
      },
    );
    return () => {
      current = false;
    };
  }, [id, attempt]);

  useEffect(() => watchReplies(id, (reply) => setReplies((shown) => [...shown, reply])), [id]);

  const loaded = answer?.of === attempt ? answer : null;

  return (
    <section data-testid="ticket-view">
      <h2>
        <span data-testid="subject">{ticket.subject}</span>{' '}
        <button data-testid="star" onClick={() => onStar(ticket)}>
          {ticket.starred ? 'unstar' : 'star'}
        </button>
      </h2>
      <div data-testid="messages">
        {loaded === null ? (
          <p>loading messages</p>
        ) : 'message' in loaded ? (
          <p>
            messages error: {loaded.message}{' '}
            <button data-testid="retry-messages" onClick={() => setAttempt(attempt + 1)}>
              retry
            </button>
          </p>
        ) : (
          <ul>
            {[...loaded.messages, ...replies].map((message, index) => (
              <li key={index} data-testid="message">
                {message.author}: {message.text}
              </li>
            ))}
          </ul>
        )}
      </div>
      {next === undefined ? null : (
        <button data-testid="next" onClick={() => onOpen(next)}>
          next
        </button>
      )}
    </section>
  );
}
