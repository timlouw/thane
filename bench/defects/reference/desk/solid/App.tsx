// The reference support desk in Solid 2.0. `server` is the tickets as the server last gave them, and `tickets` the
// tickets as they show: an optimistic store over `server` in which a star or a read mark writes what the user chose.
// That guess stands until the action that made it is over, the tickets read after its save included, and then the
// store shows `server` again. The view and the filter are signals of the app, which outlives every view, so the
// filter keeps its text while another view shows; the Ticket view is made anew for each ticket opened.
import {
  action,
  createMemo,
  createOptimisticStore,
  createSignal,
  Errored,
  For,
  isPending,
  Loading,
  onFlush,
  Show,
} from 'solid-js';
import type { JSX } from '@solidjs/web';
import { type Ticket, fetchTickets, markRead, setStarred } from './api.js';
import { TicketView } from './TicketView';

type View = { name: 'inbox' } | { name: 'starred' } | { name: 'ticket'; id: number };

const message = (thrown: unknown): string => (thrown instanceof Error ? thrown.message : String(thrown));
const label = (ticket: Ticket): string => {
  const marks = [ticket.unread ? 'unread' : '', ticket.starred ? 'starred' : ''].filter(Boolean);
  return marks.length === 0 ? ticket.subject : `${ticket.subject} (${marks.join(', ')})`;
};

function Counts(props: { tickets: Ticket[] }) {
  return (
    <p>
      <span data-testid="unread-count">{props.tickets.filter((ticket) => ticket.unread).length} unread</span>{' '}
      <span data-testid="starred-count">{props.tickets.filter((ticket) => ticket.starred).length} starred</span>
    </p>
  );
}

function Rows(props: {
  tickets: Ticket[];
  empty: string;
  onOpen: (ticket: Ticket) => void;
  onStar: (ticket: Ticket) => void;
}) {
  return (
    <ul>
      <For each={props.tickets} fallback={<p>{props.empty}</p>}>
        {(ticket) => (
          <li>
            <span data-testid="ticket" onClick={() => props.onOpen(ticket)}>
              {label(ticket)}
            </span>{' '}
            <button data-testid="star" onClick={() => props.onStar(ticket)}>
              {ticket.starred ? 'unstar' : 'star'}
            </button>
          </li>
        )}
      </For>
    </ul>
  );
}

export default function App() {
  // The first read is the signal's own, so <Loading> and <Errored> show it. A later read is asked for by an action
  // and written here when it arrives: `refresh()` would put a read that fails in <Errored>, in place of the lists
  const [server, setServer] = createSignal(() => fetchTickets());
  // `seedLoadingValue`: the store is no tickets until the first answer, which is what the counts show then
  const [tickets, setTickets] = createOptimisticStore(() => server(), [] as Ticket[], {
    key: 'id',
    seedLoadingValue: true,
  });
  const [view, setView] = createSignal<View>({ name: 'inbox' });
  const [filter, setFilter] = createSignal('');
  const [notice, setNotice] = createSignal('');
  // What an action writes is held until the action is over. The notice does not wait for that: onFlush lands it now
  const report = (text: string): void => onFlush(() => setNotice(text));

  const starred = createMemo(() => tickets.filter((ticket) => ticket.starred));
  const matching = createMemo(() =>
    tickets.filter((ticket) => ticket.subject.toLowerCase().includes(filter().toLowerCase())),
  );
  const openId = createMemo(() => {
    const now = view();
    return now.name === 'ticket' ? now.id : undefined;
  });
  const opened = createMemo(() => tickets.find((ticket) => ticket.id === openId()));
  const next = createMemo(() => {
    const at = tickets.findIndex((ticket) => ticket.id === openId());
    return at === -1 ? undefined : tickets[at + 1];
  });

  function* read(): Generator<Promise<Ticket[]>, void, Ticket[]> {
    try {
      setServer(yield fetchTickets());
    } catch (thrown) {
      report(`could not refresh: ${message(thrown)}`);
    }
  }
  const reload = action(function* () {
    report('');
    yield* read();
  });
  const star = action(function* (id: number, value: boolean) {
    report('');
    setTickets((all) => {
      const ticket = all.find((one) => one.id === id);
      if (ticket) ticket.starred = value;
    });
    try {
      yield setStarred(id, value);
    } catch (thrown) {
      report(`could not save star: ${message(thrown)}`);
      return;
    }
    // The server has this star now: the ticket keeps it if the read that follows fails
    setServer((all) => all.map((ticket) => (ticket.id === id ? { ...ticket, starred: value } : ticket)));
    yield* read();
  });
  const markOpened = action(function* (id: number) {
    setTickets((all) => {
      const ticket = all.find((one) => one.id === id);
      if (ticket) ticket.unread = false;
    });
    try {
      yield markRead(id);
    } catch (thrown) {
      report(`could not mark read: ${message(thrown)}`);
      return;
    }
    setServer((all) => all.map((ticket) => (ticket.id === id ? { ...ticket, unread: false } : ticket)));
    yield* read();
  });

  const toggle = (ticket: Ticket): void => void star(ticket.id, !ticket.starred);
  const open = (ticket: Ticket): void => {
    // The view changes now, not when the save that the opening starts is over
    const id = ticket.id;
    onFlush(() => setView({ name: 'ticket', id }));
    if (ticket.unread) void markOpened(id);
  };
  const show = (name: 'inbox' | 'starred'): void => void setView({ name });

  const gate = (content: () => JSX.Element) => (
    // `on`: after a retry <Errored> keeps the error up until the answer. This shows the fallback meanwhile
    <Loading on={isPending(() => server())} fallback={<p>loading tickets</p>}>
      <Errored
        fallback={(error, reset) => (
          <p>
            tickets error: {message(error())}{' '}
            <button data-testid="retry-tickets" onClick={reset}>
              retry
            </button>
          </p>
        )}
      >
        {/* The store does not wait for the first answer (it has its seed): this read of `server` does */}
        <Show when={server()}>{content()}</Show>
      </Errored>
    </Loading>
  );

  return (
    <main>
      <header>
        {/* The fallback takes the error so that a development build does not log it: the lists show it */}
        <Errored fallback={(_error) => <Counts tickets={[]} />}>
          <Counts tickets={tickets} />
        </Errored>
        <nav>
          <button data-testid="tab-inbox" onClick={() => show('inbox')}>
            Inbox
          </button>
          <button data-testid="tab-starred" onClick={() => show('starred')}>
            Starred
          </button>
          <button data-testid="refresh" onClick={() => reload()}>
            Refresh
          </button>
        </nav>
        <p data-testid="notice">{notice()}</p>
      </header>
      <Show when={view().name === 'inbox'}>
        <section data-testid="inbox">
          <input data-testid="filter" value={filter()} onInput={(event) => setFilter(event.currentTarget.value)} />
          {gate(() => (
            <Rows tickets={matching()} empty="no tickets" onOpen={open} onStar={toggle} />
          ))}
        </section>
      </Show>
      <Show when={view().name === 'starred'}>
        <section data-testid="starred">
          {gate(() => (
            <Rows tickets={starred()} empty="no starred tickets" onOpen={open} onStar={toggle} />
          ))}
        </section>
      </Show>
      <Show when={openId()} keyed>
        {(id) => <TicketView id={id} ticket={opened()} next={next()} onStar={toggle} onOpen={open} />}
      </Show>
    </main>
  );
}
