import { useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { fetchProducts, watchStock } from './api.js';
import type { Product } from './api.js';

type Watch = {
  id: number;
  title: string;
  paused: boolean;
  stock: number | null;
  updates: number;
};

function Shop() {
  const products = useQuery({ queryKey: ['products'], queryFn: fetchProducts });
  const [watch, setWatch] = useState<Watch | null>(null);

  // The id of the product whose feed should be open: none while the panel is closed or paused.
  const watchedId = watch !== null && !watch.paused ? watch.id : null;

  useEffect(() => {
    if (watchedId === null) return;
    const close = watchStock(watchedId, (stock) => {
      setWatch((w) =>
        w !== null && !w.paused && w.id === watchedId
          ? { ...w, stock, updates: w.updates + 1 }
          : w,
      );
    });
    return close;
  }, [watchedId]);

  function pick(p: Product) {
    setWatch((w) =>
      w !== null && w.id === p.id
        ? w
        : { id: p.id, title: p.title, paused: false, stock: null, updates: 0 },
    );
  }

  const stockText =
    watch === null || watch.stock === null
      ? 'stock: …'
      : watch.stock === 0
        ? 'stock: sold out'
        : `stock: ${watch.stock}`;

  return (
    <main>
      <section>
        {products.isFetching ? <p data-testid="products">loading products</p> : null}
        {products.isError && !products.isFetching ? (
          <>
            <p data-testid="products">{`products error: ${products.error?.message ?? 'unknown error'}`}</p>
            <button data-testid="retry-products" onClick={() => void products.refetch()}>
              retry
            </button>
          </>
        ) : null}
        <ul>
          {(products.data ?? []).map((p) => (
            <li key={p.id}>
              <button data-testid="product" onClick={() => pick(p)}>
                {p.title}
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section data-testid="panel">
        {watch === null ? (
          'pick a product'
        ) : (
          <>
            <p>{`watching ${watch.title}`}</p>
            <p data-testid="stock">{stockText}</p>
            <p data-testid="updates">
              {watch.updates === 1 ? '1 update' : `${watch.updates} updates`}
            </p>
            {watch.stock !== null && watch.stock >= 1 && watch.stock <= 3 ? (
              <span data-testid="badge">low stock</span>
            ) : null}
            <button
              data-testid="pause"
              onClick={() => setWatch((w) => (w === null ? w : { ...w, paused: !w.paused }))}
            >
              {watch.paused ? 'resume' : 'pause'}
            </button>
            <button data-testid="close" onClick={() => setWatch(null)}>
              close
            </button>
          </>
        )}
      </section>
    </main>
  );
}

export default function App() {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: false, staleTime: Infinity, refetchOnWindowFocus: false },
        },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <Shop />
    </QueryClientProvider>
  );
}
