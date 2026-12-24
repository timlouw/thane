import { useEffect, useState } from 'react';
import { watchStock, type Product } from './api.js';

export function Panel({ product, onClose }: { product: Product; onClose: () => void }) {
  const [paused, setPaused] = useState(false);
  const [{ stock, updates }, setFigures] = useState<{ stock: number | null; updates: number }>({
    stock: null,
    updates: 0,
  });

  useEffect(() => {
    if (paused) return;
    let live = true;
    const stop = watchStock(product.id, (next) => {
      if (live) setFigures((figures) => ({ stock: next, updates: figures.updates + 1 }));
    });
    return () => {
      live = false;
      stop();
    };
  }, [product.id, paused]);

  return (
    <>
      <h2>watching {product.title}</h2>
      <p data-testid="stock">stock: {stock === null ? '…' : stock === 0 ? 'sold out' : stock}</p>
      <p data-testid="updates">
        {updates} {updates === 1 ? 'update' : 'updates'}
      </p>
      {stock !== null && stock >= 1 && stock <= 3 && <p data-testid="badge">low stock</p>}
      <button type="button" data-testid="pause" onClick={() => setPaused((p) => !p)}>
        {paused ? 'resume' : 'pause'}
      </button>
      <button type="button" data-testid="close" onClick={onClose}>
        close
      </button>
    </>
  );
}
