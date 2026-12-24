import { useEffect, useState, useSyncExternalStore } from 'react';
import { createCartStore } from './store';

const money = (amount: number) => `R${amount.toFixed(2)}`;

export default function App() {
  const [store] = useState(createCartStore);
  const { lines, loadError, status } = useSyncExternalStore(store.subscribe, store.getSnapshot);

  useEffect(() => {
    store.start();
  }, [store]);

  const shown = (lines ?? []).filter((line) => line.quantity > 0);
  const total = shown.reduce((sum, line) => sum + line.price * line.quantity, 0);
  const count = shown.reduce((sum, line) => sum + line.quantity, 0);

  return (
    <main>
      <div data-testid="cart">
        {lines === null ? (
          loadError === null ? (
            <p>loading cart</p>
          ) : (
            <>
              <p>cart error: {loadError}</p>
              <button type="button" data-testid="retry-cart" onClick={store.retry}>
                Retry
              </button>
            </>
          )
        ) : shown.length === 0 ? (
          <p>cart is empty</p>
        ) : (
          <ul>
            {shown.map((line) => (
              <li key={line.id}>
                <span data-testid="line">
                  {`${line.title} x${line.quantity} ${money(line.price * line.quantity)}`}
                </span>{' '}
                <button type="button" data-testid="more" onClick={() => store.change(line.id, 1)}>
                  +
                </button>
                <button type="button" data-testid="less" onClick={() => store.change(line.id, -1)}>
                  -
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p data-testid="total">Total: {money(total)}</p>
      <p data-testid="count">{count === 1 ? '1 item' : `${count} items`}</p>
      <p data-testid="status">{status}</p>
      <button type="button" data-testid="refresh" onClick={store.refresh}>
        Refresh
      </button>
    </main>
  );
}
