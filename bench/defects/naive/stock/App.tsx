// The naive stock watcher: what a first try gives. It passes the checker and the visible tests, and has the
// defects the hidden tests look for: a feed is opened where the user clicks and closed only by pause, what the
// panel shows is not reset for the next product, and a message stays until something replaces it.
import { useEffect, useRef, useState } from 'react';
import { type Product, fetchProducts, watchStock } from './api.js';

export default function App() {
  const [products, setProducts] = useState<Product[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<Product | null>(null);
  const [stock, setStock] = useState<number | null>(null);
  const [updates, setUpdates] = useState(0);
  const [paused, setPaused] = useState(false);
  const stop = useRef<(() => void) | null>(null);

  const load = () => {
    fetchProducts()
      .then(setProducts)
      .catch((thrown: Error) => setError(thrown.message));
  };

  useEffect(() => {
    fetchProducts()
      .then(setProducts)
      .catch((thrown: Error) => setError(thrown.message));
  }, []);

  const watch = (product: Product) => {
    stop.current = watchStock(product.id, (figure) => {
      setStock(figure);
      setUpdates((count) => count + 1);
    });
  };

  const pick = (product: Product) => {
    setPicked(product);
    setPaused(false);
    watch(product);
  };

  const toggle = () => {
    if (picked === null) return;
    if (paused) watch(picked);
    else stop.current?.();
    setPaused(!paused);
  };

  return (
    <main>
      <section data-testid="products">
        {error !== null ? (
          <p>
            products error: {error}{' '}
            <button data-testid="retry-products" onClick={load}>
              retry
            </button>
          </p>
        ) : products === null ? (
          <p>loading products</p>
        ) : (
          <ul>
            {products.map((product) => (
              <li key={product.id} data-testid="product" onClick={() => pick(product)}>
                {product.title}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section data-testid="panel">
        {picked === null ? (
          <p>pick a product</p>
        ) : (
          <>
            <h2>watching {picked.title}</h2>
            <p data-testid="stock">stock: {stock === null ? '…' : stock}</p>
            <p data-testid="updates">{updates === 1 ? '1 update' : `${updates} updates`}</p>
            {stock !== null && stock <= 3 ? <p data-testid="badge">low stock</p> : null}
            <button data-testid="pause" onClick={toggle}>
              {paused ? 'resume' : 'pause'}
            </button>
            <button data-testid="close" onClick={() => setPicked(null)}>
              close
            </button>
          </>
        )}
      </section>
    </main>
  );
}
