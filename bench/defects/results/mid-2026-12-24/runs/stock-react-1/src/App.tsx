import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { fetchProducts, type Product } from './api.js';
import { Panel } from './Panel';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      staleTime: Infinity,
      networkMode: 'always',
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    },
  },
});

function Products({ onPick }: { onPick: (product: Product) => void }) {
  const { data, error, refetch } = useQuery({ queryKey: ['products'], queryFn: fetchProducts });

  if (data) {
    return (
      <ul data-testid="products">
        {data.map((product) => (
          <li key={product.id}>
            <button type="button" data-testid="product" onClick={() => onPick(product)}>
              {product.title}
            </button>
          </li>
        ))}
      </ul>
    );
  }
  if (error) {
    return (
      <div data-testid="products">
        <p>products error: {error.message}</p>
        <button type="button" data-testid="retry-products" onClick={() => void refetch()}>
          retry
        </button>
      </div>
    );
  }
  return <div data-testid="products">loading products</div>;
}

export default function App() {
  const [picked, setPicked] = useState<Product | null>(null);

  return (
    <QueryClientProvider client={queryClient}>
      <Products onPick={setPicked} />
      <section data-testid="panel">
        {picked ? (
          // The key gives each picked product a fresh panel: no figure, count or pause carries over.
          <Panel key={picked.id} product={picked} onClose={() => setPicked(null)} />
        ) : (
          <p>pick a product</p>
        )}
      </section>
    </QueryClientProvider>
  );
}
