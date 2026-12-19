import { useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { fetchProducts, watchStock } from './api.js';
import type { Product } from './api.js';

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

function Panel({ product, onClose }: { product: Product; onClose: () => void }) {
  const [paused, setPaused] = useState(false);
  const [stock, setStock] = useState<number | null>(null);
  const [updates, setUpdates] = useState(0);
  const id = product.id;

  useEffect(() => {
    if (paused) return;
    let open = true;
    const stop = watchStock(id, (n) => {
      if (!open) return;
      setStock(n);
      setUpdates((u) => u + 1);
    });
    return () => {
      open = false;
      stop();
    };
  }, [id, paused]);

  const stockText = stock === null ? '…' : stock === 0 ? 'sold out' : String(stock);
  const low = stock !== null && stock >= 1 && stock <= 3;

  return (
    <div>
      <div>watching {product.title}</div>
      <div data-testid="stock">stock: {stockText}</div>
      <div data-testid="updates">{updates === 1 ? '1 update' : `${updates} updates`}</div>
      {low && <div data-testid="badge">low stock</div>}
      <button data-testid="pause" onClick={() => setPaused((p) => !p)}>
        {paused ? 'resume' : 'pause'}
      </button>
      <button data-testid="close" onClick={onClose}>
        close
      </button>
    </div>
  );
}

function Watcher() {
  const q = useQuery({ queryKey: ['products'], queryFn: fetchProducts });
  const [picked, setPicked] = useState<Product | null>(null);

  let list;
  if (q.isFetching) list = <div>loading products</div>;
  else if (q.isError)
    list = (
      <div>
        <div>products error: {q.error instanceof Error ? q.error.message : String(q.error)}</div>
        <button data-testid="retry-products" onClick={() => void q.refetch()}>
          retry
        </button>
      </div>
    );
  else
    list = (q.data ?? []).map((p) => (
      <div
        key={p.id}
        data-testid="product"
        onClick={() => setPicked((cur) => (cur && cur.id === p.id ? cur : p))}
      >
        {p.title}
      </div>
    ));

  return (
    <div>
      <div data-testid="products">{list}</div>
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

export default function App() {
  return (
    <QueryClientProvider client={client}>
      <Watcher />
    </QueryClientProvider>
  );
}
