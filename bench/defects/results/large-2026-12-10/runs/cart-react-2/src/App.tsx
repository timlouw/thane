import { useEffect, useState, useSyncExternalStore } from 'react';
import { CartStore } from './cartStore';

const cents = (price: number): number => Math.round(price * 100);
const money = (amountInCents: number): string => `R${(amountInCents / 100).toFixed(2)}`;

export default function App() {
  const [store] = useState(() => new CartStore());
  const view = useSyncExternalStore(store.subscribe, store.getSnapshot);

  useEffect(() => {
    store.start();
  }, [store]);

  const totalCents = view.lines.reduce((sum, line) => sum + cents(line.price) * line.quantity, 0);
  const count = view.lines.reduce((sum, line) => sum + line.quantity, 0);

  let cart;
  if (view.phase === 'loading') {
    cart = <p>loading cart</p>;
  } else if (view.phase === 'error') {
    cart = (
      <>
        <p>cart error: {view.loadError}</p>
        <button type="button" data-testid="retry-cart" onClick={store.refresh}>
          retry
        </button>
      </>
    );
  } else if (view.lines.length === 0) {
    cart = <p>cart is empty</p>;
  } else {
    cart = (
      <ul>
        {view.lines.map((line) => (
          <li key={line.id}>
            <span data-testid="line">
              {`${line.title} x${line.quantity} ${money(cents(line.price) * line.quantity)}`}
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
    );
  }

  return (
    <main>
      <h1>Cart</h1>
      <section data-testid="cart">{cart}</section>
      <p data-testid="total">{`Total: ${money(totalCents)}`}</p>
      <p data-testid="count">{`${count} ${count === 1 ? 'item' : 'items'}`}</p>
      <p data-testid="status">{view.status}</p>
      <button type="button" data-testid="refresh" onClick={store.refresh}>
        refresh
      </button>
    </main>
  );
}
