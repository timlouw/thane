import { useEffect, useState, useSyncExternalStore } from 'react';
import { CartStore, money, shownLines } from './cartStore';

export default function App() {
  const [store] = useState(() => new CartStore());
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);

  useEffect(() => {
    store.start();
  }, [store]);

  const lines = shownLines(snapshot);
  const total = lines.reduce((sum, line) => sum + line.lineTotal, 0);
  const count = lines.reduce((sum, line) => sum + line.quantity, 0);
  const status = snapshot.saving > 0 ? 'saving' : snapshot.failure;

  let cart;
  if (snapshot.phase === 'loading') {
    cart = <p>loading cart</p>;
  } else if (snapshot.phase === 'error') {
    cart = (
      <>
        <p>cart error: {snapshot.loadError}</p>
        <button type="button" data-testid="retry-cart" onClick={store.retry}>
          Retry
        </button>
      </>
    );
  } else if (lines.length === 0) {
    cart = <p>cart is empty</p>;
  } else {
    cart = (
      <ul>
        {lines.map((line) => (
          <li key={line.id}>
            <span data-testid="line">
              {`${line.title} x${line.quantity} ${money(line.lineTotal)}`}
            </span>{' '}
            <button
              type="button"
              data-testid="more"
              aria-label={`one more ${line.title}`}
              onClick={() => store.change(line.id, 1)}
            >
              +
            </button>
            <button
              type="button"
              data-testid="less"
              aria-label={`one less ${line.title}`}
              onClick={() => store.change(line.id, -1)}
            >
              -
            </button>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <main>
      <h1>Cart</h1>
      <section data-testid="cart">{cart}</section>
      <p data-testid="total">{`Total: ${money(total)}`}</p>
      <p data-testid="count">{count === 1 ? '1 item' : `${count} items`}</p>
      <p data-testid="status" role="status">
        {status}
      </p>
      <button type="button" data-testid="refresh" onClick={store.refresh}>
        Refresh
      </button>
    </main>
  );
}
