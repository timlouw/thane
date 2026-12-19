import { useState } from 'react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { fetchProduct, fetchProducts } from './api.js';
import type { Category } from './api.js';

const money = (n: number) => `R${n.toFixed(2)}`;
const categories: Category[] = ['all', 'mugs', 'shirts'];

function Catalogue() {
  const [category, setCategory] = useState<Category>('all');
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const list = useQuery({
    queryKey: ['products', category],
    queryFn: () => fetchProducts(category),
  });
  const detail = useQuery({
    queryKey: ['product', selectedId],
    queryFn: () => fetchProduct(selectedId as number),
    enabled: selectedId !== null,
  });

  const rows = !list.isFetching && !list.isError && list.data ? list.data : null;
  if (rows && selectedId !== null && !rows.some((p) => p.id === selectedId)) {
    setSelectedId(null);
  }
  const shown = rows ?? [];

  let listBody;
  if (list.isFetching) listBody = <div>loading {category}</div>;
  else if (list.isError) {
    listBody = (
      <div>
        <div>list error: {list.error.message}</div>
        <button data-testid="retry-list" onClick={() => void list.refetch()}>
          retry
        </button>
      </div>
    );
  } else if (shown.length === 0) listBody = <div>no products</div>;
  else {
    listBody = shown.map((p) => (
      <div
        key={p.id}
        data-testid="product"
        aria-current={p.id === selectedId ? 'true' : undefined}
        onClick={() => setSelectedId(p.id)}
      >
        {`${p.title} ${money(p.price)}`}
      </div>
    ));
  }

  let detailBody;
  if (selectedId === null) detailBody = <div>select a product</div>;
  else {
    let inner;
    if (detail.isFetching) inner = <div>loading #{selectedId}</div>;
    else if (detail.isError) inner = <div>detail error: {detail.error.message}</div>;
    else if (detail.data === null || detail.data === undefined)
      inner = <div>detail error: product #{selectedId} not found</div>;
    else
      inner = (
        <div>
          <h2>{detail.data.title}</h2>
          <div>{money(detail.data.price)}</div>
          <p>{detail.data.description}</p>
        </div>
      );
    detailBody = (
      <div>
        {inner}
        <button data-testid="retry-detail" onClick={() => void detail.refetch()}>
          retry
        </button>
      </div>
    );
  }

  return (
    <div>
      <div>
        {categories.map((c) => (
          <button key={c} data-testid={`category-${c}`} onClick={() => setCategory(c)}>
            {c}
          </button>
        ))}
      </div>
      <div data-testid="list">{listBody}</div>
      <div data-testid="count">
        {shown.length} {shown.length === 1 ? 'product' : 'products'}
      </div>
      <div data-testid="detail">{detailBody}</div>
    </div>
  );
}

export default function App() {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: 0, refetchOnWindowFocus: false } },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <Catalogue />
    </QueryClientProvider>
  );
}
