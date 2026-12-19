import { useEffect, useState } from 'react';
import { fetchProducts, watchStock } from './api.js';

type Product = { id: number; title: string };
type Products =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ok'; items: Product[] };

function Panel({ product, onClose }: { product: Product; onClose: () => void }) {
  const [paused, setPaused] = useState(false);
  const [feedState, setFeedState] = useState<{ stock: number | null; count: number }>({
    stock: null,
    count: 0,
  });
  const id = product.id;

  useEffect(() => {
    if (paused) return;
    let live = true;
    const close = watchStock(id, (n: number) => {
      if (!live) return;
      setFeedState((s) => ({ stock: n, count: s.count + 1 }));
    });
    return () => {
      live = false;
      close();
    };
  }, [id, paused]);

  const { stock, count } = feedState;
  return (
    <div>
      <div>watching {product.title}</div>
      <div data-testid="stock">
        {stock === null ? 'stock: …' : stock === 0 ? 'stock: sold out' : `stock: ${stock}`}
      </div>
      <div data-testid="updates">{count === 1 ? '1 update' : `${count} updates`}</div>
      {stock !== null && stock >= 1 && stock <= 3 && <span data-testid="badge">low stock</span>}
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
  const [products, setProducts] = useState<Products>({ status: 'loading' });
  const [nonce, setNonce] = useState(0);
  const [picked, setPicked] = useState<Product | null>(null);

  useEffect(() => {
    let live = true;
    fetchProducts().then(
      (items: Product[]) => {
        if (live) setProducts({ status: 'ok', items });
      },
      (e: unknown) => {
        if (live) setProducts({ status: 'error', message: e instanceof Error ? e.message : String(e) });
      },
    );
    return () => {
      live = false;
    };
  }, [nonce]);

  const retry = () => {
    setProducts({ status: 'loading' });
    setNonce((n) => n + 1);
  };

  return (
    <div>
      <div data-testid="products">
        {products.status === 'loading' && 'loading products'}
        {products.status === 'error' && (
          <>
            <span>products error: {products.message}</span>
            <button data-testid="retry-products" onClick={retry}>
              retry
            </button>
          </>
        )}
        {products.status === 'ok' &&
          products.items.map((p) => (
            <div
              key={p.id}
              data-testid="product"
              onClick={() => setPicked((cur) => (cur && cur.id === p.id ? cur : p))}
            >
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
