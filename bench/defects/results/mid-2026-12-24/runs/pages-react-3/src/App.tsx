import { useEffect, useState, useSyncExternalStore } from 'react';
import { createStore, keyOf } from './store';

export default function App() {
  const [store] = useState(createStore);
  const { page, search, entries, archived, notice } = useSyncExternalStore(store.subscribe, store.getState);

  useEffect(() => store.start(), [store]);

  const entry = entries.get(keyOf(page, search));
  const answer = entry?.answer;
  const error = entry?.error;
  const rows = answer?.rows.filter((order) => !archived.has(order.id));
  const pages = answer ? Math.max(1, Math.ceil(answer.total / 5)) : undefined;

  let status = '';
  if (answer && error !== undefined) status = `could not refresh: ${error}`;
  else if (answer && entry?.reading) status = 'refreshing';

  return (
    <main>
      <h1>Orders</h1>
      <input
        data-testid="search"
        aria-label="Search orders"
        value={search}
        onChange={(event) => store.search(event.target.value)}
      />
      <button type="button" data-testid="refresh" onClick={store.refresh}>
        refresh
      </button>

      <p data-testid="status">{status}</p>
      {error !== undefined && (
        <button type="button" data-testid="retry" onClick={store.retry}>
          retry
        </button>
      )}
      <p data-testid="notice">{notice}</p>

      <div data-testid="orders">
        {!rows ? (
          <p>{error !== undefined ? `could not load orders: ${error}` : 'loading orders'}</p>
        ) : rows.length === 0 ? (
          <p>no orders</p>
        ) : (
          <ul>
            {rows.map((order) => (
              <li key={order.id}>
                <span data-testid="order">{`#${order.id} ${order.customer} R${order.amount.toFixed(2)}`}</span>{' '}
                <button type="button" data-testid="archive" onClick={() => store.archive(order.id)}>
                  archive
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <button type="button" data-testid="prev" disabled={page <= 1} onClick={store.prev}>
        prev
      </button>
      <span data-testid="pager">{pages === undefined ? `Page ${page}` : `Page ${page} of ${pages}`}</span>
      <button type="button" data-testid="next" disabled={pages === undefined || page >= pages} onClick={store.next}>
        next
      </button>
      <p data-testid="count">
        {answer ? `${answer.total} ${answer.total === 1 ? 'order' : 'orders'}` : ''}
      </p>
    </main>
  );
}
