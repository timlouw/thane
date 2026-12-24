import { For, Show, onSettled } from 'solid-js';
import { createOrders } from './store.js';

export default function App() {
  const orders = createOrders();
  const view = orders.view;

  onSettled(() => {
    orders.load();
  });

  const status = () => {
    const { rows, pending, error } = view();
    if (!rows) return '';
    if (error !== null) return `could not refresh: ${error}`;
    return pending ? 'refreshing' : '';
  };

  const empty = () => {
    const { rows, error } = view();
    if (rows) return rows.length === 0 ? 'no orders' : '';
    return error !== null ? `could not load orders: ${error}` : 'loading orders';
  };

  const pager = () => {
    const { page, pages } = view();
    return pages === undefined ? `Page ${page}` : `Page ${page} of ${pages}`;
  };

  const count = () => {
    const { total } = view();
    if (total === undefined) return '';
    return total === 1 ? '1 order' : `${total} orders`;
  };

  const lastPage = () => {
    const { page, pages } = view();
    return pages === undefined || page >= pages;
  };

  return (
    <main>
      <input data-testid="search" aria-label="search" onInput={(e) => orders.search(e.currentTarget.value)} />
      <button data-testid="refresh" onClick={() => orders.refresh()}>
        refresh
      </button>
      <p data-testid="status">{status()}</p>
      <p data-testid="notice">{view().notice}</p>
      <Show when={view().error !== null}>
        <button data-testid="retry" onClick={() => orders.load()}>
          retry
        </button>
      </Show>
      <div data-testid="orders">
        <p>{empty()}</p>
        <ul>
          <For each={view().rows ?? []} keyed={(order) => order.id}>
            {(order) => (
              <li>
                <span data-testid="order">{`#${order().id} ${order().customer} R${order().amount.toFixed(2)}`}</span>{' '}
                <button data-testid="archive" onClick={() => orders.archive(order().id)}>
                  archive
                </button>
              </li>
            )}
          </For>
        </ul>
      </div>
      <button data-testid="prev" disabled={view().page === 1} onClick={() => orders.turn(-1)}>
        prev
      </button>
      <span data-testid="pager">{pager()}</span>
      <button data-testid="next" disabled={lastPage()} onClick={() => orders.turn(1)}>
        next
      </button>
      <p data-testid="count">{count()}</p>
    </main>
  );
}
