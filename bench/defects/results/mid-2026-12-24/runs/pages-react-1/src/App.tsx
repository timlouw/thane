import { useEffect, useState, useSyncExternalStore } from 'react';
import { createStore, keyOf } from './store';

const PAGE_SIZE = 5;

export default function App() {
  const [store] = useState(createStore);
  const state = useSyncExternalStore(store.subscribe, store.getState);
  useEffect(() => store.start(), [store]);

  const { page, search, archived, notice } = state;
  const key = keyOf(page, search);
  const answer = state.kept.get(key)?.answer;
  const read = state.reads.get(key);
  const error = read?.error ?? null;

  const pages = answer ? Math.max(1, Math.ceil(answer.total / PAGE_SIZE)) : null;
  const rows = answer?.rows.filter((order) => !archived.has(order.id));

  let status = '';
  if (answer && error !== null) status = `could not refresh: ${error}`;
  else if (answer && read?.pending) status = 'refreshing';

  return (
    <main>
      <input
        data-testid="search"
        aria-label="Search orders"
        value={search}
        onChange={(event) => store.search(event.target.value)}
      />
      <button data-testid="refresh" onClick={store.refresh}>
        refresh
      </button>
      <div data-testid="status">{status}</div>
      <div data-testid="notice">{notice}</div>
      <div data-testid="orders">
        {rows ? (
          rows.length === 0 ? (
            'no orders'
          ) : (
            <ul>
              {rows.map((order) => (
                <li key={order.id}>
                  <span data-testid="order">{`#${order.id} ${order.customer} R${order.amount.toFixed(2)}`}</span>{' '}
                  <button data-testid="archive" onClick={() => store.archive(order.id)}>
                    archive
                  </button>
                </li>
              ))}
            </ul>
          )
        ) : error !== null ? (
          `could not load orders: ${error}`
        ) : (
          'loading orders'
        )}
      </div>
      {error !== null && (
        <button data-testid="retry" onClick={store.retry}>
          retry
        </button>
      )}
      <button data-testid="prev" disabled={page === 1} onClick={store.prev}>
        prev
      </button>
      <span data-testid="pager">{pages === null ? `Page ${page}` : `Page ${page} of ${pages}`}</span>
      <button data-testid="next" disabled={pages === null || page >= pages} onClick={store.next}>
        next
      </button>
      <div data-testid="count">{answer ? `${answer.total} ${answer.total === 1 ? 'order' : 'orders'}` : ''}</div>
    </main>
  );
}
