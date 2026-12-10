import { useState } from 'react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { fetchProduct, fetchProducts, type Category, type Product } from './api.js';

// A failure is shown at once, so the page never retries on its own; the retry buttons ask again.
const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});

const CATEGORIES: Category[] = ['all', 'mugs', 'shirts'];

const price = (value: number) => `R${value.toFixed(2)}`;
const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

function Catalogue() {
  const [category, setCategory] = useState<Category>('all');
  const [selectedId, setSelectedId] = useState<number | null>(null);

  // Each query is keyed by what it asks for, so only the answer for the current category or product is read.
  const list = useQuery({
    queryKey: ['products', category],
    queryFn: () => fetchProducts(category),
  });
  const detail = useQuery({
    queryKey: ['product', selectedId],
    queryFn: ({ queryKey: [, id] }) => fetchProduct(id as number),
    enabled: selectedId !== null,
  });

  // The list: loading while its request is in the air (also during a retry), then an error, else the rows.
  const listLoading = list.isPending || list.isFetching;
  // The rows the list shows now, once its answer for the current category has arrived.
  const shown: Product[] | undefined = !listLoading && list.isSuccess ? list.data : undefined;
  const rows: Product[] = shown ?? [];

  // The selection follows the list. This runs while rendering, once per new answer, so the page never shows
  // a product that is no longer among the rows.
  const [checkedRows, setCheckedRows] = useState(shown);
  if (checkedRows !== shown) {
    setCheckedRows(shown);
    if (shown && selectedId !== null && !shown.some((p) => p.id === selectedId)) {
      setSelectedId(null);
    }
  }

  let listBody;
  if (listLoading) {
    listBody = <p>loading {category}</p>;
  } else if (list.isError) {
    listBody = <p>list error: {errorText(list.error)}</p>;
  } else if (rows.length === 0) {
    listBody = <p>no products</p>;
  } else {
    listBody = (
      <ul>
        {rows.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              data-testid="product"
              aria-current={p.id === selectedId ? 'true' : undefined}
              onClick={() => setSelectedId(p.id)}
            >
              {`${p.title} ${price(p.price)}`}
            </button>
          </li>
        ))}
      </ul>
    );
  }

  // The detail: what is selected and its answer; nothing of the product selected before is shown while loading.
  let detailBody;
  if (selectedId === null) {
    detailBody = <p>select a product</p>;
  } else if (detail.isFetching) {
    detailBody = <p>loading #{selectedId}</p>;
  } else if (detail.isError) {
    detailBody = <p>detail error: {errorText(detail.error)}</p>;
  } else if (detail.data === null) {
    detailBody = <p>detail error: product #{selectedId} not found</p>;
  } else if (detail.data) {
    detailBody = (
      <>
        <h2>{detail.data.title}</h2>
        <p>{price(detail.data.price)}</p>
        <p>{detail.data.description}</p>
      </>
    );
  }

  return (
    <main>
      <div>
        {CATEGORIES.map((c) => (
          <button
            key={c}
            type="button"
            data-testid={`category-${c}`}
            aria-pressed={c === category}
            onClick={() => setCategory(c)}
          >
            {c}
          </button>
        ))}
      </div>

      <section>
        <div data-testid="list">{listBody}</div>
        {list.isError && !listLoading && (
          <button type="button" data-testid="retry-list" onClick={() => void list.refetch()}>
            Retry
          </button>
        )}
        <p data-testid="count">
          {rows.length} {rows.length === 1 ? 'product' : 'products'}
        </p>
      </section>

      <section>
        <div data-testid="detail">{detailBody}</div>
        {selectedId !== null && (
          <button type="button" data-testid="retry-detail" onClick={() => void detail.refetch()}>
            Retry
          </button>
        )}
      </section>
    </main>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <Catalogue />
    </QueryClientProvider>
  );
}
