import { useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { fetchProducts, watchStock } from './api.js';

/** The product the panel shows: its latest figure, the figures received, and whether its feed is paused */
type View = {
  id: number;
  title: string;
  latest: number | null;
  updates: number;
  paused: boolean;
};

// No retries: a failed request must show its error at once, and a retry is asked for by the user
const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <Shop />
    </QueryClientProvider>
  );
}

function Shop() {
  const products = useQuery({ queryKey: ['products'], queryFn: fetchProducts });
  const [view, setView] = useState<View | null>(null);

  // The feed is open only while a product is shown and not paused
  const watchedId = view !== null && !view.paused ? view.id : null;

  useEffect(() => {
    if (watchedId === null) return;
    let open = true;
    const close = watchStock(watchedId, (stock) => {
      if (!open) return;
      setView((v) =>
        v !== null && v.id === watchedId && !v.paused
          ? { ...v, latest: stock, updates: v.updates + 1 }
          : v,
      );
    });
    return () => {
      open = false;
      close();
    };
  }, [watchedId]);

  function pick(id: number, title: string) {
    // Picking the product already shown changes nothing
    setView((v) => (v !== null && v.id === id ? v : { id, title, latest: null, updates: 0, paused: false }));
  }

  return (
    <main>
      <section data-testid="products">
        {products.isPending || (products.isError && products.isFetching) ? (
          'loading products'
        ) : products.isError ? (
          <>
            <p>
              {`products error: ${products.error instanceof Error ? products.error.message : String(products.error)}`}
            </p>
            <button data-testid="retry-products" onClick={() => void products.refetch()}>
              retry
            </button>
          </>
        ) : (
          <ul>
            {products.data.map((p) => (
              <li key={p.id}>
                <button data-testid="product" onClick={() => pick(p.id, p.title)}>
                  {p.title}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section data-testid="panel">
        {view === null ? (
          'pick a product'
        ) : (
          <>
            <h2>{`watching ${view.title}`}</h2>
            <p data-testid="stock">
              {view.latest === null
                ? 'stock: …'
                : view.latest === 0
                  ? 'stock: sold out'
                  : `stock: ${view.latest}`}
            </p>
            <p data-testid="updates">{`${view.updates} ${view.updates === 1 ? 'update' : 'updates'}`}</p>
            {view.latest !== null && view.latest >= 1 && view.latest <= 3 ? (
              <p data-testid="badge">low stock</p>
            ) : null}
            <button data-testid="pause" onClick={() => setView((v) => (v === null ? v : { ...v, paused: !v.paused }))}>
              {view.paused ? 'resume' : 'pause'}
            </button>
            <button data-testid="close" onClick={() => setView(null)}>
              close
            </button>
          </>
        )}
      </section>
    </main>
  );
}
