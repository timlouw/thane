import { useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { fetchProducts, watchStock, type Product } from './api.js';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      staleTime: Infinity,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    },
  },
});

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <StockWatcher />
    </QueryClientProvider>
  );
}

function StockWatcher() {
  const [picked, setPicked] = useState<Product | null>(null);

  const pick = (product: Product) => {
    setPicked((current) => (current !== null && current.id === product.id ? current : product));
  };

  return (
    <main>
      <Products onPick={pick} />
      <section data-testid="panel">
        {picked === null ? (
          <p>pick a product</p>
        ) : (
          <Panel key={picked.id} product={picked} onClose={() => setPicked(null)} />
        )}
      </section>
    </main>
  );
}

function Products({ onPick }: { onPick: (product: Product) => void }) {
  const query = useQuery({ queryKey: ['products'], queryFn: fetchProducts });

  let body;
  if (query.isFetching) {
    body = <p>loading products</p>;
  } else if (query.isError) {
    body = (
      <>
        <p>products error: {query.error.message}</p>
        <button type="button" data-testid="retry-products" onClick={() => void query.refetch()}>
          retry
        </button>
      </>
    );
  } else if (query.data) {
    body = (
      <ul>
        {query.data.map((product) => (
          <li key={product.id}>
            <button type="button" data-testid="product" onClick={() => onPick(product)}>
              {product.title}
            </button>
          </li>
        ))}
      </ul>
    );
  } else {
    body = <p>loading products</p>;
  }

  return <section data-testid="products">{body}</section>;
}

type Feed = { stock: number | null; updates: number };

function Panel({ product, onClose }: { product: Product; onClose: () => void }) {
  const [paused, setPaused] = useState(false);
  const [feed, setFeed] = useState<Feed>({ stock: null, updates: 0 });
  const id = product.id;

  useEffect(() => {
    if (paused) return;
    let active = true;
    const close = watchStock(id, (stock) => {
      if (!active) return;
      setFeed((prev) => ({ stock, updates: prev.updates + 1 }));
    });
    return () => {
      active = false;
      close();
    };
  }, [id, paused]);

  const { stock, updates } = feed;
  const low = stock !== null && stock >= 1 && stock <= 3;

  return (
    <div>
      <h2>watching {product.title}</h2>
      <p data-testid="stock">
        stock: {stock === null ? '…' : stock === 0 ? 'sold out' : stock}
      </p>
      <p data-testid="updates">
        {updates} {updates === 1 ? 'update' : 'updates'}
      </p>
      {low && <span data-testid="badge">low stock</span>}
      <button type="button" data-testid="pause" onClick={() => setPaused((p) => !p)}>
        {paused ? 'resume' : 'pause'}
      </button>
      <button type="button" data-testid="close" onClick={onClose}>
        close
      </button>
    </div>
  );
}
