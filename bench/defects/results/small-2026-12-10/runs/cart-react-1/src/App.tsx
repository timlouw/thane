import { useEffect, useSyncExternalStore, type ReactNode } from 'react';
import { cart, cents, money, shownLines } from './cart.js';

export default function App() {
  const state = useSyncExternalStore(cart.subscribe, cart.getState);

  useEffect(() => {
    cart.start();
  }, []);

  const lines = shownLines(state);
  const total = lines.reduce((sum, line) => sum + cents(line.price) * line.quantity, 0);
  const count = lines.reduce((sum, line) => sum + line.quantity, 0);
  const status = state.saving > 0 ? 'saving' : (state.error ?? '');

  let body: React.ReactNode;
  if (state.server === null && state.loadError === null) {
    body = 'loading cart';
  } else if (state.loadError !== null) {
    body = (
      <>
        {`cart error: ${state.loadError}`}{' '}
        <button data-testid="retry-cart" onClick={() => cart.retry()}>
          retry
        </button>
      </>
    );
  } else if (lines.length === 0) {
    body = 'cart is empty';
  } else {
    body = (
      <ul>
        {lines.map((line) => (
          <li key={line.id}>
            <span data-testid="line">
              {`${line.title} x${line.quantity} ${money(cents(line.price) * line.quantity)}`}
            </span>{' '}
            <button data-testid="more" onClick={() => cart.change(line.id, 1)}>
              more
            </button>{' '}
            <button data-testid="less" onClick={() => cart.change(line.id, -1)}>
              less
            </button>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <main>
      <section data-testid="cart">{body}</section>
      <p data-testid="total">{`Total: ${money(total)}`}</p>
      <p data-testid="count">{`${count} ${count === 1 ? 'item' : 'items'}`}</p>
      <p data-testid="status">{status}</p>
      <button data-testid="refresh" onClick={() => cart.refresh()}>
        refresh
      </button>
    </main>
  );
}
