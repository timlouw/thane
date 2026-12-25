import { useEffect, useState, useSyncExternalStore } from 'react';
import { OrdersStore, pageCount } from './ordersStore';

export default function App() {
  const [store] = useState(() => new OrdersStore());
  useSyncExternalStore(store.subscribe, store.getVersion);
  useEffect(() => {
    store.show();
  }, [store]);

  const { page, search } = store.view;
  const shown = store.shown();
  const data = shown?.data;
  const pages = data ? pageCount(data.total) : 1;
  const rows = data?.rows.filter((order) => !store.isArchived(order.id)) ?? [];

  let list;
  if (!data) {
    list = shown?.error !== undefined ? `could not load orders: ${shown.error}` : 'loading orders';
  } else if (rows.length === 0) {
    list = 'no orders';
  } else {
    list = (
      <ul>
        {rows.map((order) => (
          <li key={order.id}>
            <span data-testid="order">{`#${order.id} ${order.customer} R${order.amount.toFixed(2)}`}</span>
            <button data-testid="archive" onClick={() => store.archive(order.id)}>
              archive
            </button>
          </li>
        ))}
      </ul>
    );
  }

  let status = '';
  if (data && shown?.inFlight) status = 'refreshing';
  else if (data && shown?.error !== undefined) status = `could not refresh: ${shown.error}`;

  return (
    <main>
      <input data-testid="search" value={search} onChange={(e) => store.setSearch(e.target.value)} />
      <div data-testid="orders">{list}</div>
      <p data-testid="status">{status}</p>
      {shown?.error !== undefined && (
        <button data-testid="retry" onClick={() => store.show()}>
          retry
        </button>
      )}
      <div>
        <button data-testid="prev" disabled={page === 1} onClick={() => store.goTo(page - 1)}>
          prev
        </button>
        <span data-testid="pager">{data ? `Page ${page} of ${pages}` : `Page ${page}`}</span>
        <button data-testid="next" disabled={!data || page >= pages} onClick={() => store.goTo(page + 1)}>
          next
        </button>
      </div>
      <p data-testid="count">{data ? `${data.total} ${data.total === 1 ? 'order' : 'orders'}` : ''}</p>
      <button data-testid="refresh" onClick={() => store.refresh()}>
        refresh
      </button>
      <p data-testid="notice">{store.notice}</p>
    </main>
  );
}
