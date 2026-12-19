import { useEffect, useState } from 'react';
import { fetchProducts, watchStock, type Product } from './api.js';

type Load =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ok'; products: Product[] };

function Panel({ product, onClose }: { product: Product; onClose: () => void }) {
  const [stock, setStock] = useState<number | null>(null);
  const [updates, setUpdates] = useState(0);
  const [paused, setPaused] = useState(false);
  const id = product.id;

  useEffect(() => {
    if (paused) return;
    let open = true;
    const close = watchStock(id, (n) => {
      if (!open) return;
      setStock(n);
      setUpdates((u) => u + 1);
    });
    return () => {
      open = false;
      close();
    };
  }, [id, paused]);

  const stockText = stock === null ? '…' : stock === 0 ? 'sold out' : String(stock);
  return (
    <div>
      <div>watching {product.title}</div>
      <div data-testid="stock">stock: {stockText}</div>
      <div data-testid="updates">{updates === 1 ? '1 update' : `${updates} updates`}</div>
      {stock !== null && stock >= 1 && stock <= 3 ? <div data-testid="badge">low stock</div> : null}
      <button data-testid="pause" onClick={() => setPaused((p) => !p)}>
        {paused ? 'resume' : 'pause'}
      </button>
      <button data-testid="close" onClick={onClose}>
        close
      </button>
    </div>
  );
}

export default function App() {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [picked, setPicked] = useState<Product | null>(null);

  useEffect(() => {
    let live = true;
    fetchProducts().then(
      (products) => {
        if (live) setLoad({ kind: 'ok', products });
      },
      (e: unknown) => {
        if (live) setLoad({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
      },
    );
    return () => {
      live = false;
    };
  }, [attempt]);

  const retry = () => {
    setLoad({ kind: 'loading' });
    setAttempt((a) => a + 1);
  };

  return (
    <div>
      <div data-testid="products">
        {load.kind === 'loading' && 'loading products'}
        {load.kind === 'error' && (
          <>
            <span>products error: {load.message}</span>
            <button data-testid="retry-products" onClick={retry}>
              retry
            </button>
          </>
        )}
        {load.kind === 'ok' &&
          load.products.map((p) => (
            <div key={p.id} data-testid="product" onClick={() => setPicked((c) => (c?.id === p.id ? c : p))}>
              {p.title}
            </div>
          ))}
      </div>
      <div data-testid="panel">
        {picked ? (
          <Panel key={picked.id} product={picked} onClose={() => setPicked(null)} />
        ) : (
          'pick a product'
        )}
      </div>
    </div>
  );
}
