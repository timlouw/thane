import { useEffect, useState, useSyncExternalStore } from 'react';
import { CartStore } from './store';

const money = (n: number) => 'R' + n.toFixed(2);

export default function App() {
  const [store] = useState(() => new CartStore());
  const s = useSyncExternalStore(store.subscribe, store.getSnapshot);
  useEffect(() => {
    store.start();
  }, [store]);

  const total = s.lines.reduce((a, l) => a + l.price * l.quantity, 0);
  const count = s.lines.reduce((a, l) => a + l.quantity, 0);
  const status = s.saving ? 'saving' : s.message;

  let body;
  if (s.data === null && s.loadError === null) body = <p>loading cart</p>;
  else if (s.data === null)
    body = (
      <div>
        <p>cart error: {s.loadError}</p>
        <button data-testid="retry-cart" onClick={() => store.refresh()}>
          retry
        </button>
      </div>
    );
  else if (s.lines.length === 0) body = <p>cart is empty</p>;
  else
    body = (
      <ul>
        {s.lines.map((l) => (
          <li key={l.id}>
            <span data-testid="line">{`${l.title} x${l.quantity} ${money(l.price * l.quantity)}`}</span>{' '}
            <button data-testid="more" onClick={() => store.change(l.id, 1)}>
              more
            </button>
            <button data-testid="less" onClick={() => store.change(l.id, -1)}>
              less
            </button>
          </li>
        ))}
      </ul>
    );

  return (
    <div>
      <div data-testid="cart">{body}</div>
      <button data-testid="refresh" onClick={() => store.refresh()}>
        refresh
      </button>
      <div data-testid="status">{status}</div>
      <div data-testid="total">{`Total: ${money(total)}`}</div>
      <div data-testid="count">{`${count} ${count === 1 ? 'item' : 'items'}`}</div>
    </div>
  );
}
