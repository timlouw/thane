import { useState } from 'react';
import { QueryClient, QueryClientProvider, skipToken, useQuery } from '@tanstack/react-query';
import { fetchProduct, fetchProducts } from './api.js';
import type { Category, Product } from './api.js';

const CATEGORIES: Category[] = ['all', 'mugs', 'shirts'];

// Each request carries an attempt number that rises on every ask (a category change or a retry), so an answer
// is only ever shown for the request that asked for it, and a new request starts with no data at all.
type ListRequest = { category: Category; attempt: number };
type Selection = { id: number; attempt: number };

const price = (n: number): string => `R${n.toFixed(2)}`;
const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

function Catalogue() {
  const [list, setList] = useState<ListRequest>({ category: 'all', attempt: 0 });
  const [selection, setSelection] = useState<Selection | null>(null);
  // The last list answer the selection was checked against, so the check runs once per answer
  const [checked, setChecked] = useState<Product[] | undefined>(undefined);

  const products = useQuery({
    queryKey: ['products', list.category, list.attempt],
    queryFn: () => fetchProducts(list.category),
  });

  if (products.data !== undefined && products.data !== checked) {
    setChecked(products.data);
    if (selection && !products.data.some((p) => p.id === selection.id)) {
      setSelection(null);
    }
  }

  const rows: Product[] = products.isSuccess ? products.data : [];

  const detail = useQuery({
    queryKey: ['product', selection?.id, selection?.attempt],
    queryFn: selection ? () => fetchProduct(selection.id) : skipToken,
  });

  const chooseCategory = (category: Category) =>
    setList((l) => (l.category === category ? l : { category, attempt: l.attempt + 1 }));

  const retryList = () => setList((l) => ({ ...l, attempt: l.attempt + 1 }));

  const choose = (id: number) => setSelection((s) => (s?.id === id ? s : { id, attempt: 0 }));

  const retryDetail = () => setSelection((s) => (s ? { id: s.id, attempt: s.attempt + 1 } : s));

  let listContent;
  if (products.isPending) {
    listContent = `loading ${list.category}`;
  } else if (products.isError) {
    listContent = (
      <>
        <p>list error: {errorText(products.error)}</p>
        <button type="button" data-testid="retry-list" onClick={retryList}>
          Retry
        </button>
      </>
    );
  } else if (rows.length === 0) {
    listContent = 'no products';
  } else {
    listContent = (
      <ul>
        {rows.map((p) => {
          const current = selection?.id === p.id;
          return (
            <li key={p.id}>
              <button
                type="button"
                data-testid="product"
                aria-current={current ? 'true' : undefined}
                onClick={() => choose(p.id)}
              >
                {`${p.title} ${price(p.price)}`}
              </button>
            </li>
          );
        })}
      </ul>
    );
  }

  let detailContent;
  if (!selection) {
    detailContent = 'select a product';
  } else if (detail.isPending) {
    detailContent = `loading #${selection.id}`;
  } else if (detail.isError) {
    detailContent = `detail error: ${errorText(detail.error)}`;
  } else if (detail.data === null) {
    detailContent = `detail error: product #${selection.id} not found`;
  } else {
    detailContent = (
      <>
        <h2>{detail.data.title}</h2>
        <p>{price(detail.data.price)}</p>
        <p>{detail.data.description}</p>
      </>
    );
  }

  return (
    <main>
      <nav>
        {CATEGORIES.map((c) => (
          <button
            key={c}
            type="button"
            data-testid={`category-${c}`}
            aria-pressed={list.category === c}
            onClick={() => chooseCategory(c)}
          >
            {c}
          </button>
        ))}
      </nav>

      <div data-testid="list">{listContent}</div>
      <p data-testid="count">{`${rows.length} ${rows.length === 1 ? 'product' : 'products'}`}</p>

      <section data-testid="detail">
        {detailContent}
        {selection && (
          <button type="button" data-testid="retry-detail" onClick={retryDetail}>
            Retry
          </button>
        )}
      </section>
    </main>
  );
}

export default function App() {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <Catalogue />
    </QueryClientProvider>
  );
}
