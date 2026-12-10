import { useEffect, useState, useSyncExternalStore } from 'react';
import { CartStore } from './cartStore';

const cents = (price: number, quantity: number): number => Math.round(price * 100) * quantity;
const money = (amountInCents: number): string => `R${(amountInCents / 100).toFixed(2)}`;

export default function App() {
  const [store] = useState(() => new CartStore());
  const cart = useSyncExternalStore(store.subscribe, store.getSnapshot);

  useEffect(() => {
    store.start();
  }, [store]);

  const total = cart.lines.reduce((sum, line) => sum + cents(line.price, line.quantity), 0);
  const count = cart.lines.reduce((sum, line) => sum + line.quantity, 0);

  return (
    <main>
      <h1>Cart</h1>
      <div data-testid="cart">
        {cart.phase === 'loading' && <p>loading cart</p>}
        {cart.phase === 'error' && (
          <p>
            cart error: {cart.loadError}{' '}
            <button type="button" data-testid="retry-cart" onClick={store.refresh}>
              retry
            </button>
          </p>
        )}
        {cart.phase === 'ready' &&
          (cart.lines.length === 0 ? (
            <p>cart is empty</p>
          ) : (
            <ul>
              {cart.lines.map((line) => (
                <li key={line.id}>
                  <span data-testid="line">
                    {line.title} x{line.quantity} {money(cents(line.price, line.quantity))}
                  </span>{' '}
                  <button type="button" data-testid="more" onClick={() => store.more(line.id)}>
                    more
                  </button>{' '}
                  <button type="button" data-testid="less" onClick={() => store.less(line.id)}>
                    less
                  </button>
                </li>
              ))}
            </ul>
          ))}
      </div>
      <p data-testid="status">{cart.status}</p>
      <p data-testid="total">Total: {money(total)}</p>
      <p data-testid="count">
        {count} {count === 1 ? 'item' : 'items'}
      </p>
      <button type="button" data-testid="refresh" onClick={store.refresh}>
        refresh
      </button>
    </main>
  );
}
