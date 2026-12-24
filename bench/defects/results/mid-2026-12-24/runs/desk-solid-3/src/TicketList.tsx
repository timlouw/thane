import { For, Show } from "solid-js";
import type { Ticket } from "./api.js";
import type { Desk } from "./desk";
import { StarButton } from "./StarButton";

function label(ticket: Ticket): string {
  const marks = [ticket.unread ? "unread" : "", ticket.starred ? "starred" : ""].filter(Boolean);
  return marks.length ? `${ticket.subject} (${marks.join(", ")})` : ticket.subject;
}

/** The rows of the tickets that `include` picks, or what stands in their place. */
export function TicketList(props: {
  desk: Desk;
  include: (ticket: Ticket) => boolean;
  empty: string;
  onOpen: (id: number) => void;
}) {
  const rows = () => props.desk.tickets()?.filter((t) => props.include(t)) ?? [];
  return (
    <Show
      when={props.desk.tickets()}
      fallback={
        <Show when={props.desk.loadError() !== null} fallback={<p>loading tickets</p>}>
          <p>tickets error: {props.desk.loadError()}</p>
          <button data-testid="retry-tickets" onClick={() => props.desk.retry()}>
            retry
          </button>
        </Show>
      }
    >
      <Show when={rows().length > 0} fallback={<p>{props.empty}</p>}>
        <ul>
          <For each={rows()} keyed={(t) => t.id}>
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
    </Show>
  );
}
