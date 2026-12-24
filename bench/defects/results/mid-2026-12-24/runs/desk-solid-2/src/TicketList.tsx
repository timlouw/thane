import { For, Show } from 'solid-js';
import type { Ticket } from './api.js';
import type { Desk } from './desk';
import { StarButton } from './StarButton';

const label = (ticket: Ticket) => {
  const marks = [ticket.unread && 'unread', ticket.starred && 'starred'].filter(Boolean);
  return marks.length ? `${ticket.subject} (${marks.join(', ')})` : ticket.subject;
};

/** The rows of a list view, or what stands in their place until the tickets are there */
export function TicketList(props: { desk: Desk; tickets: Ticket[]; empty: string; onOpen: (id: number) => void }) {
  return (
    <Show
      when={props.desk.loaded()}
      fallback={
        <Show when={props.desk.error() !== null} fallback={<p>loading tickets</p>}>
          <p>{`tickets error: ${props.desk.error()}`}</p>
          <button data-testid="retry-tickets" onClick={() => props.desk.retry()}>
            retry
          </button>
        </Show>
      }
    >
      <ul>
        <For each={props.tickets} keyed={(t) => t.id} fallback={<li>{props.empty}</li>}>
          {(ticket) => (
            <li>
              <button data-testid="ticket" onClick={() => props.onOpen(ticket().id)}>
                {label(ticket())}
              </button>
              <StarButton starred={ticket().starred} onClick={() => props.desk.toggleStar(ticket().id)} />
            </li>
          )}
        </For>
      </ul>
    </Show>
  );
}
