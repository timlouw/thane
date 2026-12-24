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
    return watchStock(product.id, (next) => {
      setFigures((figures) => ({ stock: next, updates: figures.updates + 1 }));
    });
  }, [product.id, paused]);

  return (
    <>
      <h2>watching {product.title}</h2>
      <p data-testid="stock">stock: {stock === null ? '…' : stock === 0 ? 'sold out' : stock}</p>
      <p data-testid="updates">
        {updates} {updates === 1 ? 'update' : 'updates'}
      </p>
      {stock !== null && stock >= 1 && stock <= 3 && <p data-testid="badge">low stock</p>}
      <button type="button" data-testid="pause" onClick={() => setPaused(!paused)}>
        {paused ? 'resume' : 'pause'}
      </button>
      <button type="button" data-testid="close" onClick={onClose}>
        close
      </button>
    </>
  );
}
