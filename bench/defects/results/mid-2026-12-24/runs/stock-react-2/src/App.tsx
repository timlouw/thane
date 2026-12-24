import { useState } from 'react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { fetchProducts, type Product } from './api.js';
import { Panel } from './Panel';

function Products({ onPick }: { onPick: (product: Product) => void }) {
  const { data, error, isPending, refetch } = useQuery({
    queryKey: ['products'],
    queryFn: fetchProducts,
    retry: false,
    networkMode: 'always',
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  if (isPending) return <p>loading products</p>;
  if (!data) {
    return (
      <>
        <p>{`products error: ${error?.message}`}</p>
        <button type="button" data-testid="retry-products" onClick={() => void refetch()}>
          retry
        </button>
      </>
    );
  }
  return (
    <ul>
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

export default function App() {
  const [client] = useState(() => new QueryClient());
  const [picked, setPicked] = useState<Product | null>(null);

  return (
    <QueryClientProvider client={client}>
      <div data-testid="products">
        <Products onPick={setPicked} />
      </div>
      <div data-testid="panel">
        {picked ? (
          // Keyed by product: another pick starts from nothing, the same pick keeps the panel as it is
          <Panel key={picked.id} product={picked} onClose={() => setPicked(null)} />
        ) : (
          <p>pick a product</p>
        )}
      </div>
    </QueryClientProvider>
  );
}
