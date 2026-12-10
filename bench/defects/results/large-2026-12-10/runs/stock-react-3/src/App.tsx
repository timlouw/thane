import { useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { fetchProducts, watchStock, type Product } from './api.js';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      staleTime: Infinity,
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
    if (picked?.id === product.id) return;
    setPicked(product);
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

  return <section data-testid="products">{body}</section>;
}

function Panel({ product, onClose }: { product: Product; onClose: () => void }) {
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

  const stockText = stock === null ? '…' : stock === 0 ? 'sold out' : String(stock);
  const low = stock !== null && stock >= 1 && stock <= 3;

  return (
    <div>
      <p>watching {product.title}</p>
      <p data-testid="stock">stock: {stockText}</p>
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
    </div>
  );
}
