import { useEffect, useReducer } from 'react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { fetchProducts, watchStock } from './api.js';
import type { Product } from './api.js';
import { idle, isLowStock, stockText, updatesText, watchReducer } from './watch';

const queryClient = new QueryClient();

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <Shop />
    </QueryClientProvider>
  );
}

function Shop() {
  const products = useQuery({
    queryKey: ['products'],
    queryFn: fetchProducts,
    retry: false,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  const [watch, dispatch] = useReducer(watchReducer, idle);

  // one feed at a time: the feed of the product shown, none while the panel is closed or paused
  useEffect(() => {
    if (watch.productId === null || watch.paused) return;
    const id = watch.productId;
    let live = true;
    const close = watchStock(id, (stock) => {
      if (live) dispatch({ type: 'figure', id, stock });
    });
    return () => {
      live = false;
      close();
    };
  }, [watch.productId, watch.paused]);

  const loading = products.isPending || (products.isFetching && products.isError);
  const picked: Product | undefined = products.data?.find((p) => p.id === watch.productId);

  return (
    <main>
      <section data-testid="products">
        {loading ? (
          <p>loading products</p>
        ) : products.isError ? (
          <>
            <p>{`products error: ${products.error.message}`}</p>
            <button data-testid="retry-products" onClick={() => void products.refetch()}>
              retry
            </button>
          </>
        ) : (
          <ul>
            {products.data?.map((p) => (
              <li key={p.id}>
                <button data-testid="product" onClick={() => dispatch({ type: 'pick', id: p.id })}>
                  {p.title}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section data-testid="panel">
        {watch.productId === null || picked === undefined ? (
          'pick a product'
        ) : (
          <>
            <h2>{`watching ${picked.title}`}</h2>
            <p data-testid="stock">{stockText(watch.stock)}</p>
            <p data-testid="updates">{updatesText(watch.updates)}</p>
            {isLowStock(watch.stock) && <span data-testid="badge">low stock</span>}
            <button data-testid="pause" onClick={() => dispatch({ type: 'togglePause' })}>
              {watch.paused ? 'resume' : 'pause'}
            </button>
            <button data-testid="close" onClick={() => dispatch({ type: 'close' })}>
              close
            </button>
          </>
        )}
      </section>
    </main>
  );
}
