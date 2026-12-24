import { useEffect, useState } from 'react';
import { watchStock, type Product } from './api.js';

export function Panel({ product, onClose }: { product: Product; onClose: () => void }) {
  const [paused, setPaused] = useState(false);
  const [feed, setFeed] = useState<{ stock: number | null; updates: number }>({ stock: null, updates: 0 });
  const { id } = product;

  useEffect(() => {
    if (paused) return;
    return watchStock(id, (stock) => setFeed((last) => ({ stock, updates: last.updates + 1 })));
  }, [id, paused]);

  const { stock, updates } = feed;
  const shown = stock === null ? '…' : stock === 0 ? 'sold out' : String(stock);

  return (
    <>
      <h2>{`watching ${product.title}`}</h2>
      <p data-testid="stock">{`stock: ${shown}`}</p>
      <p data-testid="updates">{`${updates} ${updates === 1 ? 'update' : 'updates'}`}</p>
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
