// The reference stock watcher in React 19: plain hooks. The feed is an effect of the product that is watched:
// its cleanup closes the feed, so a feed is open exactly while the panel shows its product and is not paused.
import { useEffect, useState } from 'react';
import { type Product, fetchProducts, watchStock } from './api.js';

type Answer = { of: number; products: Product[] } | { of: number; message: string };
type Watch = { id: number; title: string; paused: boolean; stock: number | null; updates: number };

export default function App() {
  const [attempt, setAttempt] = useState(0);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [watch, setWatch] = useState<Watch | null>(null);

  useEffect(() => {
    let current = true;
    fetchProducts().then(
      (products) => {
        if (current) setAnswer({ of: attempt, products });
      },
      (thrown: Error) => {
        if (current) setAnswer({ of: attempt, message: thrown.message });
      },
    );
    return () => {
      current = false;
    };
  }, [attempt]);

  // The product whose feed is open now: none while the panel is closed or paused
  const watched = watch === null || watch.paused ? null : watch.id;
  useEffect(() => {
    if (watched === null) return;
    return watchStock(watched, (stock) =>
      setWatch((now) => (now !== null && now.id === watched ? { ...now, stock, updates: now.updates + 1 } : now)),
    );
  }, [watched]);

  const pick = (product: Product): void => {
    if (watch?.id === product.id) return;
    setWatch({ id: product.id, title: product.title, paused: false, stock: null, updates: 0 });
  };

  const list = answer?.of === attempt ? answer : null;

  return (
    <main>
      <section data-testid="products">
        {list === null ? (
          <p>loading products</p>
        ) : 'message' in list ? (
          <p>
            products error: {list.message}{' '}
            <button data-testid="retry-products" onClick={() => setAttempt(attempt + 1)}>
              retry
            </button>
          </p>
        ) : (
          <ul>
            {list.products.map((product) => (
              <li key={product.id} data-testid="product" onClick={() => pick(product)}>
                {product.title}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section data-testid="panel">
        {watch === null ? (
          <p>pick a product</p>
        ) : (
          <>
            <h2>watching {watch.title}</h2>
            <p data-testid="stock">
              stock: {watch.stock === null ? '…' : watch.stock === 0 ? 'sold out' : watch.stock}
            </p>
            <p data-testid="updates">{watch.updates === 1 ? '1 update' : `${watch.updates} updates`}</p>
            {watch.stock !== null && watch.stock >= 1 && watch.stock <= 3 ? <p data-testid="badge">low stock</p> : null}
            <button data-testid="pause" onClick={() => setWatch({ ...watch, paused: !watch.paused })}>
              {watch.paused ? 'resume' : 'pause'}
            </button>
            <button data-testid="close" onClick={() => setWatch(null)}>
              close
            </button>
          </>
        )}
      </section>
    </main>
  );
}
