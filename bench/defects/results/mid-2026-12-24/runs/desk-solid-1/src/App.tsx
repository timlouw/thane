import { createMemo, createSignal, Match, Show, Switch } from 'solid-js';
import type { Ticket } from './api.js';
import { createDesk } from './store.js';
import { TicketList } from './TicketList.js';
import { TicketView } from './TicketView.js';

/** what is under the header; each opening of a ticket is a new object */
type View = { name: 'inbox' } | { name: 'starred' } | { name: 'ticket'; id: number };

export default function App() {
  const desk = createDesk();
  const [view, setView] = createSignal<View>({ name: 'inbox' });
  const [filter, setFilter] = createSignal('');

  const matching = createMemo(() => {
    const wanted = filter().toLowerCase();
    return desk.tickets().filter((t) => t.subject.toLowerCase().includes(wanted));
  });
  const starred = createMemo(() => desk.tickets().filter((t) => t.starred));
  const unreadCount = () => desk.tickets().filter((t) => t.unread).length;

  const opening = createMemo(() => {
    const current = view();
    return current.name === 'ticket' ? current : null;
  });

  const open = (ticket: Ticket) => {
    desk.opening(ticket);
    setView({ name: 'ticket', id: ticket.id });
  };

  return (
    <main>
      <header>
        <span data-testid="unread-count">{`${unreadCount()} unread`}</span>{' '}
        <span data-testid="starred-count">{`${starred().length} starred`}</span>
        <nav>
          <button data-testid="tab-inbox" onClick={() => setView({ name: 'inbox' })}>
            Inbox
          </button>
          <button data-testid="tab-starred" onClick={() => setView({ name: 'starred' })}>
            Starred
          </button>
          <button data-testid="refresh" onClick={() => desk.refresh()}>
            refresh
          </button>
        </nav>
        <p data-testid="notice">{desk.notice()}</p>
      </header>
      <Switch>
        <Match when={view().name === 'inbox'}>
          <section data-testid="inbox">
            <input data-testid="filter" value={filter()} onInput={(e) => setFilter(e.currentTarget.value)} />
            <TicketList desk={desk} tickets={matching()} empty="no tickets" onOpen={open} />
          </section>
        </Match>
        <Match when={view().name === 'starred'}>
          <section data-testid="starred">
            <TicketList desk={desk} tickets={starred()} empty="no starred tickets" onOpen={open} />
          </section>
        </Match>
      </Switch>
      <Show when={opening()} keyed>
        {(current) => {
          const index = () => desk.tickets().findIndex((t) => t.id === current.id);
          return (
            <TicketView
              id={current.id}
              ticket={desk.tickets()[index()]}
              next={index() < 0 ? undefined : desk.tickets()[index() + 1]}
              onStar={(ticket) => desk.toggleStar(ticket)}
              onOpen={open}
            />
          );
        }}
      </Show>
    </main>
  );
}
