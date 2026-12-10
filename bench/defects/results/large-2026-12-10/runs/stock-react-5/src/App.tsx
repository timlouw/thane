import { useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { fetchProducts, watchStock } from './api.js';
import type { Product } from './api.js';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      staleTime: Infinity,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      refetchOnMount: false,
    },
  },
});

function Products({ onPick }: { onPick: (product: Product) => void }) {
  const query = useQuery({ queryKey: ['products'], queryFn: () => fetchProducts() });

  let body;
  if (query.isFetching || query.isPending) {
    body = <p>loading products</p>;
  } else if (query.isError) {
    body = (
      <p>
        products error: {query.error.message}{' '}
        <button data-testid="retry-products" type="button" onClick={() => void query.refetch()}>
          retry
        </button>
      </p>
    );
  } else {
    body = (
      <ul>
        {query.data.map((product) => (
          <li key={product.id} data-testid="product" onClick={() => onPick(product)} style={{ cursor: 'pointer' }}>
            {product.title}
          </li>
        ))}
      </ul>
    );
  }

  return <section data-testid="products">{body}</section>;
}

function Watcher({ product, onClose }: { product: Product; onClose: () => void }) {
  const [stock, setStock] = useState<number | null>(null);
  const [updates, setUpdates] = useState(0);
  const [paused, setPaused] = useState(false);
  const id = product.id;

  useEffect(() => {
    if (paused) return;
    let active = true;
    const stop = watchStock(id, (figure) => {
      if (!active) return;
      setStock(figure);
      setUpdates((n) => n + 1);
    });
    return () => {
      active = false;
      stop();
    };
  }, [id, paused]);

  const stockText = stock === null ? '…' : stock === 0 ? 'sold out' : String(stock);

  return (
    <>
      <p>watching {product.title}</p>
      <p data-testid="stock">stock: {stockText}</p>
      <p data-testid="updates">{updates === 1 ? '1 update' : `${updates} updates`}</p>
      {stock !== null && stock >= 1 && stock <= 3 && <p data-testid="badge">low stock</p>}
      <button data-testid="pause" type="button" onClick={() => setPaused((p) => !p)}>
        {paused ? 'resume' : 'pause'}
      </button>
      <button data-testid="close" type="button" onClick={onClose}>
        close
      </button>
    </>
  );
}

function Page() {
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
          <Watcher key={picked.id} product={picked} onClose={() => setPicked(null)} />
        )}
      </section>
    </main>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <Page />
    </QueryClientProvider>
  );
}
