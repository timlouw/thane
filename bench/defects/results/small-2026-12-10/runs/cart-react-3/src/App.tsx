import { useEffect, useState, useSyncExternalStore } from 'react';
import { createCart, lineViews, money } from './cart.js';

export default function App() {
  const [cart] = useState(createCart);
  const state = useSyncExternalStore(cart.subscribe, cart.getState);

  useEffect(() => {
    cart.start();
  }, [cart]);

  const lines = lineViews(state);
  const total = lines.reduce((sum, line) => sum + line.cents, 0);
  const count = lines.reduce((sum, line) => sum + line.quantity, 0);
  const saving = Object.values(state.saves).some((n) => n > 0);
  const status = saving ? 'saving' : (state.failure ?? '');

  return (
    <main>
      <section data-testid="cart">
        {!state.loaded && state.loadError === null && <p>loading cart</p>}
        {!state.loaded && state.loadError !== null && (
          <>
            <p>{`cart error: ${state.loadError}`}</p>
            <button data-testid="retry-cart" onClick={() => cart.retry()}>
              Retry
            </button>
          </>
        )}
        {state.loaded && lines.length === 0 && <p>cart is empty</p>}
        {state.loaded && lines.length > 0 && (
          <ul>
            {lines.map((line) => (
              <li key={line.id}>
                <span data-testid="line">{`${line.title} x${line.quantity} ${money(line.cents)}`}</span>
                <button data-testid="more" onClick={() => cart.change(line.id, 1)}>
                  more
                </button>
                <button data-testid="less" onClick={() => cart.change(line.id, -1)}>
                  less
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p data-testid="total">{`Total: ${money(total)}`}</p>
      <p data-testid="count">{count === 1 ? '1 item' : `${count} items`}</p>
      <p data-testid="status">{status}</p>
      <button data-testid="refresh" onClick={() => cart.refresh()}>
        Refresh
      </button>
    </main>
  );
}
