import { useEffect, useState, useSyncExternalStore } from 'react';
import { createCartStore } from './cart-store';

export default function App() {
  const [store] = useState(createCartStore);
  const view = useSyncExternalStore(store.subscribe, store.getView);

  useEffect(() => {
    store.start();
  }, [store]);

  return (
    <main>
      <section data-testid="cart">
        {!view.loaded && view.loadError === null && <p>loading cart</p>}
        {view.loadError !== null && (
          <>
            <p>{`cart error: ${view.loadError}`}</p>
            <button data-testid="retry-cart" onClick={() => store.retry()}>
              retry
            </button>
          </>
        )}
        {view.loaded && view.lines.length === 0 && <p>cart is empty</p>}
        {view.lines.length > 0 && (
          <ul>
            {view.lines.map((line) => (
              <li key={line.id}>
                <span data-testid="line">{line.label}</span>
                <button data-testid="more" onClick={() => store.change(line.id, 1)}>
                  more
                </button>
                <button data-testid="less" onClick={() => store.change(line.id, -1)}>
                  less
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <p data-testid="total">{view.total}</p>
      <p data-testid="count">{view.count}</p>
      <p data-testid="status">{view.status}</p>
      <button data-testid="refresh" onClick={() => store.refresh()}>
        refresh
      </button>
    </main>
  );
}
