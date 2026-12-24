import { createSignal, Match, Show, Switch } from 'solid-js';
import { createDesk } from './desk';
import { TicketList } from './TicketList';
import { TicketView } from './TicketView';

type View = { name: 'inbox' } | { name: 'starred' } | { name: 'ticket'; id: number };

export default function App() {
  const desk = createDesk();
  const [view, setView] = createSignal<View>({ name: 'inbox' });
  const [filter, setFilter] = createSignal('');

  const open = (id: number) => {
    setView({ name: 'ticket', id });
    desk.read(id);
  };
  const opened = () => {
    const current = view();
    return current.name === 'ticket' ? current : undefined;
  };
  const matching = () => {
    const wanted = filter().toLowerCase();
    return desk.tickets().filter((t) => t.subject.toLowerCase().includes(wanted));
  };

  return (
    <main>
      <header>
        <span data-testid="unread-count">{`${desk.tickets().filter((t) => t.unread).length} unread`}</span>
        <span data-testid="starred-count">{`${desk.tickets().filter((t) => t.starred).length} starred`}</span>
        <button data-testid="tab-inbox" onClick={() => setView({ name: 'inbox' })}>
          Inbox
        </button>
        <button data-testid="tab-starred" onClick={() => setView({ name: 'starred' })}>
          Starred
        </button>
        <button data-testid="refresh" onClick={() => desk.refresh()}>
          refresh
        </button>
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
            <TicketList
              desk={desk}
              tickets={desk.tickets().filter((t) => t.starred)}
              empty="no starred tickets"
              onOpen={open}
            />
          </section>
        </Match>
      </Switch>
      <Show when={opened()} keyed>
        {(ticket) => <TicketView id={ticket.id} desk={desk} onOpen={open} />}
      </Show>
    </main>
  );
}
