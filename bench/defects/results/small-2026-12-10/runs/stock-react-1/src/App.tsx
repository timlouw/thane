import { useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { fetchProducts, watchStock } from './api.js';
import type { Product } from './api.js';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false, staleTime: Infinity, refetchOnWindowFocus: false },
  },
});

/** The product the panel shows; `token` tells its figures apart from those of any other pick */
type Selection = { product: Product; token: number };

/** The figures received for the selection with this token */
type Figures = { token: number; stock: number | null; count: number };

function Products({ onPick }: { onPick: (product: Product) => void }) {
  const query = useQuery({ queryKey: ['products'], queryFn: fetchProducts });

  let status: string | null = null;
  if (!query.data && query.isFetching) {
    status = 'loading products';
  } else if (query.error && !query.isFetching) {
    status = `products error: ${query.error.message}`;
  }

  return (
    <div data-testid="products">
      {status !== null && <p>{status}</p>}
      {query.error && !query.isFetching && (
        <button
          data-testid="retry-products"
          onClick={() => {
            void query.refetch();
          }}
        >
          retry
        </button>
      )}
      {query.data && (
        <ul>
          {query.data.map((product) => (
            <li key={product.id}>
              <button
                data-testid="product"
                onClick={() => {
                  onPick(product);
                }}
              >
                {product.title}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Watcher() {
  const [selection, setSelection] = useState<Selection | null>(null);
  const [paused, setPaused] = useState(false);
  const [figures, setFigures] = useState<Figures>({ token: 0, stock: null, count: 0 });

  // One feed at a time: open for the shown product unless closed or paused; the cleanup closes it.
  useEffect(() => {
    if (!selection || paused) return;
    const { product, token } = selection;
    return watchStock(product.id, (stock) => {
      setFigures((prev) => (prev.token === token ? { token, stock, count: prev.count + 1 } : prev));
    });
  }, [selection, paused]);

  const pick = (product: Product) => {
    if (selection?.product.id === product.id) return;
    const token = figures.token + 1;
    setSelection({ product, token });
    setFigures({ token, stock: null, count: 0 });
    setPaused(false);
  };

  const close = () => {
    setSelection(null);
    setPaused(false);
  };

  const stockText =
    figures.stock === null ? 'stock: …' : figures.stock === 0 ? 'stock: sold out' : `stock: ${figures.stock}`;
  const updatesText = `${figures.count} ${figures.count === 1 ? 'update' : 'updates'}`;
  const low = figures.stock !== null && figures.stock >= 1 && figures.stock <= 3;

  return (
    <main>
      <Products onPick={pick} />
      <section data-testid="panel">
        {selection ? (
          <>
            <h2>{`watching ${selection.product.title}`}</h2>
            <p data-testid="stock">{stockText}</p>
            <p data-testid="updates">{updatesText}</p>
            {low && <span data-testid="badge">low stock</span>}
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

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <Watcher />
    </QueryClientProvider>
  );
}
