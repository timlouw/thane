import { useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { fetchProducts, watchStock, type Product } from './api.js';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      staleTime: Infinity,
      gcTime: Infinity,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      refetchOnMount: false,
    },
  },
});

type Watch = {
  product: Product;
  paused: boolean;
  stock: number | null;
  updates: number;
};

function Products({ onPick }: { onPick: (product: Product) => void }) {
  const query = useQuery({ queryKey: ['products'], queryFn: fetchProducts });

  let body;
  if (query.isFetching || query.isPending) {
    body = <p>loading products</p>;
  } else if (query.isError) {
    body = (
      <>
        <p>products error: {query.error.message}</p>
        <button data-testid="retry-products" onClick={() => void query.refetch()}>
          retry
        </button>
      </>
    );
  } else {
    body = (
      <ul>
        {query.data.map((product) => (
          <li key={product.id}>
            <button data-testid="product" onClick={() => onPick(product)}>
              {product.title}
            </button>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <section data-testid="products">
      <h2>Products</h2>
      {body}
    </section>
  );
}

function Panel({
  watch,
  onClose,
  onTogglePause,
}: {
  watch: Watch | null;
  onClose: () => void;
  onTogglePause: () => void;
}) {
  if (watch === null) {
    return (
      <section data-testid="panel">
        <p>pick a product</p>
      </section>
    );
  }
  const { product, paused, stock, updates } = watch;
  const low = stock !== null && stock >= 1 && stock <= 3;
  return (
    <section data-testid="panel">
      <h2>watching {product.title}</h2>
      <p data-testid="stock">
        {stock === null ? 'stock: …' : stock === 0 ? 'stock: sold out' : `stock: ${stock}`}
      </p>
      <p data-testid="updates">{updates === 1 ? '1 update' : `${updates} updates`}</p>
      {low && <p data-testid="badge">low stock</p>}
      <button data-testid="pause" onClick={onTogglePause}>
        {paused ? 'resume' : 'pause'}
      </button>
      <button data-testid="close" onClick={onClose}>
        close
      </button>
    </section>
  );
}

function StockWatcher() {
  const [watch, setWatch] = useState<Watch | null>(null);

  const productId = watch?.product.id ?? null;
  const paused = watch?.paused ?? false;

  useEffect(() => {
    if (productId === null || paused) return;
    const stop = watchStock(productId, (stock) => {
      setWatch((current) =>
        current !== null && current.product.id === productId && !current.paused
          ? { ...current, stock, updates: current.updates + 1 }
          : current,
      );
    });
    return stop;
  }, [productId, paused]);

  const pick = (product: Product) => {
    setWatch((current) =>
      current !== null && current.product.id === product.id
        ? current
        : { product, paused: false, stock: null, updates: 0 },
    );
  };

  const close = () => setWatch(null);

  const togglePause = () => {
    setWatch((current) => (current === null ? current : { ...current, paused: !current.paused }));
  };

  return (
    <main>
      <Products onPick={pick} />
      <Panel watch={watch} onClose={close} onTogglePause={togglePause} />
    </main>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <StockWatcher />
    </QueryClientProvider>
  );
}
