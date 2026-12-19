// The reference orders in React 19: one reducer, no library. Every answer is kept under its page and search
// (`kept`), with the read of that key in the air and the failure of its latest read. What shows is the entry of the
// page and search shown, so an answer for another key is kept and never shown. The archives in the air or accepted
// (`archived`) are left out of every answer, whatever it is and whenever it arrived.
import { useEffect, useReducer, useRef } from 'react';
import { type OrderPage, archiveOrder, fetchOrders } from './api.js';

type Entry = {
  /** the latest answer that arrived for the key */
  answer?: OrderPage;
  /** the latest read of the key, while it is in the air */
  reading?: number;
  /** the message of the latest read, when it failed */
  failure?: string;
};

type State = {
  page: number;
  search: string;
  kept: Record<string, Entry>;
  archived: Record<number, true>;
  notice: string;
};

type Event =
  | { type: 'show'; page: number; search: string }
  | { type: 'reading'; key: string; read: number }
  | { type: 'answer'; key: string; read: number; answer: OrderPage }
  | { type: 'failed'; key: string; read: number; message: string }
  | { type: 'refresh' }
  | { type: 'archive'; id: number }
  | { type: 'declined'; id: number; message: string };

const START: State = { page: 1, search: '', kept: {}, archived: {}, notice: '' };
const keyOf = (page: number, search: string): string => `${page}\n${search}`;
const PER_PAGE = 5;

function reduce(state: State, event: Event): State {
  const entry = (key: string): Entry => state.kept[key] ?? {};
  const write = (key: string, next: Entry): State => ({ ...state, kept: { ...state.kept, [key]: next } });
  switch (event.type) {
    case 'show':
      return { ...state, page: event.page, search: event.search };
    case 'reading':
      return write(event.key, { answer: entry(event.key).answer, reading: event.read });
    case 'answer': {
      const before = entry(event.key);
      const latest = before.reading === event.read;
      return write(event.key, latest ? { answer: event.answer } : { ...before, answer: event.answer });
    }
    case 'failed': {
      const before = entry(event.key);
      if (before.reading !== event.read) return state;
      return write(event.key, { answer: before.answer, failure: event.message });
    }
    case 'refresh':
      return { ...state, kept: {}, notice: '' };
    case 'archive':
      return { ...state, archived: { ...state.archived, [event.id]: true }, notice: '' };
    case 'declined': {
      const archived = { ...state.archived };
      delete archived[event.id];
      return { ...state, archived, notice: `could not archive #${event.id}: ${event.message}` };
    }
  }
}

const amount = (value: number): string => `R${value.toFixed(2)}`;

export default function App() {
  const [state, dispatch] = useReducer(reduce, START);
  const reads = useRef(0);
  // The page and search shown, for the read an accepted archive asks: written where they change
  const shown = useRef({ page: 1, search: '' });

  const read = (page: number, search: string): void => {
    const key = keyOf(page, search);
    const mine = ++reads.current;
    dispatch({ type: 'reading', key, read: mine });
    fetchOrders(page, search).then(
      (answer) => dispatch({ type: 'answer', key, read: mine, answer }),
      (thrown: Error) => dispatch({ type: 'failed', key, read: mine, message: thrown.message }),
    );
  };

  const show = (page: number, search: string): void => {
    shown.current = { page, search };
    dispatch({ type: 'show', page, search });
    read(page, search);
  };

  useEffect(() => {
    const key = keyOf(1, '');
    const mine = ++reads.current;
    dispatch({ type: 'reading', key, read: mine });
    fetchOrders(1, '').then(
      (answer) => dispatch({ type: 'answer', key, read: mine, answer }),
      (thrown: Error) => dispatch({ type: 'failed', key, read: mine, message: thrown.message }),
    );
  }, []);

  const archive = (id: number): void => {
    dispatch({ type: 'archive', id });
    archiveOrder(id).then(
      () => read(shown.current.page, shown.current.search),
      (thrown: Error) => dispatch({ type: 'declined', id, message: thrown.message }),
    );
  };

  const entry = state.kept[keyOf(state.page, state.search)] ?? {};
  const answer = entry.answer;
  const rows = (answer?.rows ?? []).filter((order) => !state.archived[order.id]);
  const pages = answer === undefined ? 0 : Math.max(1, Math.ceil(answer.total / PER_PAGE));
  const status =
    answer === undefined
      ? ''
      : entry.reading !== undefined
        ? 'refreshing'
        : entry.failure !== undefined
          ? `could not refresh: ${entry.failure}`
          : '';

  return (
    <main>
      <input
        data-testid="search"
        value={state.search}
        placeholder="search"
        onChange={(event) => show(1, event.target.value)}
      />
      <button
        data-testid="refresh"
        onClick={() => {
          dispatch({ type: 'refresh' });
          read(state.page, state.search);
        }}
      >
        refresh
      </button>
      <p data-testid="status">{status}</p>
      <p data-testid="notice">{state.notice}</p>
      <section data-testid="orders">
        {answer !== undefined ? (
          rows.length === 0 ? (
            <p>no orders</p>
          ) : (
            <ul>
              {rows.map((order) => (
                <li key={order.id}>
                  <span data-testid="order">
                    #{order.id} {order.customer} {amount(order.amount)}
                  </span>{' '}
                  <button data-testid="archive" onClick={() => archive(order.id)}>
                    archive
                  </button>
                </li>
              ))}
            </ul>
          )
        ) : entry.failure !== undefined && entry.reading === undefined ? (
          <p>could not load orders: {entry.failure}</p>
        ) : (
          <p>loading orders</p>
        )}
      </section>
      {entry.failure !== undefined && entry.reading === undefined && (
        <button data-testid="retry" onClick={() => read(state.page, state.search)}>
          retry
        </button>
      )}
      <nav>
        <button data-testid="prev" disabled={state.page <= 1} onClick={() => show(state.page - 1, state.search)}>
          prev
        </button>
        <span data-testid="pager">
          {answer === undefined ? `Page ${state.page}` : `Page ${state.page} of ${pages}`}
        </span>
        <button
          data-testid="next"
          disabled={answer === undefined || state.page >= pages}
          onClick={() => show(state.page + 1, state.search)}
        >
          next
        </button>
      </nav>
      <p data-testid="count">{answer === undefined ? '' : answer.total === 1 ? '1 order' : `${answer.total} orders`}</p>
    </main>
  );
}
