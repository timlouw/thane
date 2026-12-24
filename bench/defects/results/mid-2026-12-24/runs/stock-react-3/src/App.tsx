import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Product } from './api.js';
import { Panel } from './Panel';
import { Products } from './Products';

export default function App() {
  const [client] = useState(() => new QueryClient());
  const [picked, setPicked] = useState<Product | null>(null);

  return (
    <QueryClientProvider client={client}>
      <Products onPick={setPicked} />
      <section data-testid="panel">
        {picked === null ? (
          <p>pick a product</p>
        ) : (
          // Keyed by product, so that nothing of one product's panel carries over to another's
          <Panel key={picked.id} product={picked} onClose={() => setPicked(null)} />
        )}
      </section>
    </QueryClientProvider>
  );
}
