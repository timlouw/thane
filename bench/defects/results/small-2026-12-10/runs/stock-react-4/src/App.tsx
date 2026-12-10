import { useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { fetchProducts, watchStock } from './api.js';

type Product = { id: number; title: string };

// A pick of a product. Each pick makes a new session, so figures from an earlier pick never count for this one.
type Session = { product: Product };
type Figures = { session: Session; stock: number; count: number };

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false, staleTime: Infinity, refetchOnWindowFocus: false, refetchOnReconnect: false },
  },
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
  const [session, setSession] = useState<Session | null>(null);
  const [paused, setPaused] = useState(false);
  const [figures, setFigures] = useState<Figures | null>(null);

  // Figures only count while they belong to the session the panel shows.
  const shown = figures && session && figures.session === session ? figures : null;
  const stock = shown ? shown.stock : null;
  const count = shown ? shown.count : 0;

  // One feed at a time: it is open only while a product is picked and not paused.
  useEffect(() => {
    if (!session || paused) return;
    let active = true;
    const close = watchStock(session.product.id, (value) => {
      if (!active) return;
      setFigures((f) => ({
        session,
        stock: value,
        count: (f && f.session === session ? f.count : 0) + 1,
      }));
    });
    return () => {
      active = false;
      close();
    };
  }, [session, paused]);

  function pick(product: Product) {
    if (session && session.product.id === product.id) return;
    setSession({ product });
    setPaused(false);
  }

  function close() {
    setSession(null);
    setPaused(false);
  }

  const failure = products.error instanceof Error ? products.error.message : String(products.error);

  return (
    <main>
      <section>
        {products.isFetching ? (
          <p data-testid="products">loading products</p>
        ) : products.isError ? (
          <>
            <p data-testid="products">{`products error: ${failure}`}</p>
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
        {session ? (
          <>
            <h2>{`watching ${session.product.title}`}</h2>
            <p data-testid="stock">
              {stock === null ? 'stock: …' : stock === 0 ? 'stock: sold out' : `stock: ${stock}`}
            </p>
            <p data-testid="updates">{count === 1 ? '1 update' : `${count} updates`}</p>
            {stock !== null && stock >= 1 && stock <= 3 ? <span data-testid="badge">low stock</span> : null}
            <button data-testid="pause" onClick={() => setPaused((p) => !p)}>
              {paused ? 'resume' : 'pause'}
            </button>
            <button data-testid="close" onClick={close}>
              close
            </button>
          </>
        ) : (
          <p>pick a product</p>
        )}
      </section>
    </main>
  );
}
