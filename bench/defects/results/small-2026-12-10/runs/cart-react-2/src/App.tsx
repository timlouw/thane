import { useSyncExternalStore } from 'react';
import { CartStore } from './cartStore';

const cart = new CartStore();

const money = (cents: number): string => `R${(cents / 100).toFixed(2)}`;

export default function App() {
  const view = useSyncExternalStore(cart.subscribe, cart.getView);

  return (
    <main>
      <h1>Cart</h1>
      <section data-testid="cart">
        {view.loading ? (
          'loading cart'
        ) : view.loadError !== null ? (
          <>
            <p>{`cart error: ${view.loadError}`}</p>
            <button type="button" data-testid="retry-cart" onClick={() => cart.refresh(true)}>
              retry
            </button>
          </>
        ) : view.empty ? (
          <p>cart is empty</p>
        ) : (
          <ul>
            {view.lines.map((line) => (
              <li key={line.id}>
                <span data-testid="line">{`${line.title} x${line.quantity} ${money(line.cents)}`}</span>
                <button type="button" data-testid="more" onClick={() => cart.change(line.id, 1)}>
                  more
                </button>
                <button type="button" data-testid="less" onClick={() => cart.change(line.id, -1)}>
                  less
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <p data-testid="total">{`Total: ${money(view.totalCents)}`}</p>
      <p data-testid="count">{`${view.count} ${view.count === 1 ? 'item' : 'items'}`}</p>
      <p data-testid="status">{view.status}</p>
      <button type="button" data-testid="refresh" onClick={() => cart.refresh(true)}>
        refresh
      </button>
    </main>
  );
}
