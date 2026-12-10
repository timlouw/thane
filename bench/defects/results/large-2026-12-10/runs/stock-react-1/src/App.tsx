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

function Products({ onPick }: { onPick: (product: Product) => void }) {
  const query = useQuery({ queryKey: ['products'], queryFn: () => fetchProducts() });

  let body;
  if (query.isFetching || query.isPending) {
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
  } else {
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
  }

  return (
    <section data-testid="products">
      <h2>Products</h2>
      {body}
    </section>
  );
}

function Watcher({ product, onClose }: { product: Product; onClose: () => void }) {
  const [stock, setStock] = useState<number | null>(null);
  const [updates, setUpdates] = useState(0);
  const [paused, setPaused] = useState(false);
  const id = product.id;

  useEffect(() => {
    if (paused) return;
    let open = true;
    const close = watchStock(id, (figure) => {
      if (!open) return;
      setStock(figure);
      setUpdates((n) => n + 1);
    });
    return () => {
      open = false;
      close();
    };
  }, [id, paused]);

  const low = stock !== null && stock >= 1 && stock <= 3;

  return (
    <>
      <p>watching {product.title}</p>
      <p data-testid="stock">stock: {stock === null ? '…' : stock === 0 ? 'sold out' : stock}</p>
      <p data-testid="updates">
        {updates} {updates === 1 ? 'update' : 'updates'}
      </p>
      {low && <p data-testid="badge">low stock</p>}
      <button type="button" data-testid="pause" onClick={() => setPaused((p) => !p)}>
        {paused ? 'resume' : 'pause'}
      </button>
      <button type="button" data-testid="close" onClick={onClose}>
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
      <h1>Live stock</h1>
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
