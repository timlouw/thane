import { For, Match, Show, Switch } from 'solid-js';
import type { Ticket } from './api.js';
import type { Desk } from './store.js';
import { StarButton } from './StarButton.js';

const label = (t: Ticket) => {
  const marks = [t.unread ? 'unread' : '', t.starred ? 'starred' : ''].filter(Boolean).join(', ');
  return marks ? `${t.subject} (${marks})` : t.subject;
};

export function TicketList(props: {
  desk: Desk;
  tickets: Ticket[];
  empty: string;
  onOpen: (ticket: Ticket) => void;
}) {
  return (
    <Switch>
      <Match when={props.desk.loaded()}>
        <Show when={props.tickets.length > 0} fallback={<p>{props.empty}</p>}>
          <ul>
            <For each={props.tickets} keyed={(t) => t.id}>
              {(ticket) => (
                <li>
                  <button data-testid="ticket" onClick={() => props.onOpen(ticket())}>
                    {label(ticket())}
                  </button>{' '}
                  <StarButton starred={ticket().starred} onClick={() => props.desk.toggleStar(ticket())} />
                </li>
              )}
            </For>
          </ul>
        </Show>
      </Match>
      <Match when={props.desk.loadError() !== null}>
        <p>tickets error: {props.desk.loadError()}</p>
        <button data-testid="retry-tickets" onClick={() => props.desk.retry()}>
          retry
        </button>
      </Match>
      <Match when={true}>
        <p>loading tickets</p>
      </Match>
    </Switch>
  );
}
