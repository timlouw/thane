import { useEffect, useState, useSyncExternalStore } from 'react';
import { createStore } from './store';

const money = (n: number) => `R${n.toFixed(2)}`;

export default function App() {
  const [store] = useState(createStore);
  const snap = useSyncExternalStore(store.subscribe, store.getSnapshot);
  useEffect(() => {
    store.init();
  }, [store]);

  const total = snap.lines.reduce((s, l) => s + l.price * l.quantity, 0);
  const count = snap.lines.reduce((s, l) => s + l.quantity, 0);

  let body;
  if (snap.phase === 'loading') body = <p>loading cart</p>;
  else if (snap.phase === 'error')
    body = (
      <div>
        <p>cart error: {snap.error}</p>
        <button data-testid="retry-cart" onClick={() => store.retry()}>
          retry
        </button>
      </div>
    );
  else if (snap.lines.length === 0) body = <p>cart is empty</p>;
  else
    body = (
      <ul>
        {snap.lines.map((l) => (
          <li key={l.id}>
            <span data-testid="line">{`${l.title} x${l.quantity} ${money(l.price * l.quantity)}`}</span>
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
      <div data-testid="status">{snap.status}</div>
      <div data-testid="total">{`Total: ${money(total)}`}</div>
      <div data-testid="count">{`${count} ${count === 1 ? 'item' : 'items'}`}</div>
    </div>
  );
}
