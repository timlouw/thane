import { useState } from 'react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { fetchProduct, fetchProducts, type Category } from './api.js';

const CATEGORIES: Category[] = ['all', 'mugs', 'shirts'];

const price = (value: number) => `R${value.toFixed(2)}`;

export default function App() {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            // Every request has a key of its own, so an answer is never reused or refetched.
            staleTime: Infinity,
            gcTime: 0,
            retry: false,
            refetchOnWindowFocus: false,
            refetchOnReconnect: false,
            networkMode: 'always',
          },
        },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <Catalogue />
    </QueryClientProvider>
  );
}

function Catalogue() {
  // `request` numbers tell one ask from the next, also for the same category or product.
  const [list, setList] = useState<{ category: Category; request: number }>({
    category: 'all',
    request: 0,
  });
  const [selected, setSelected] = useState<{ id: number; request: number } | null>(null);
  const [lastDetailRequest, setLastDetailRequest] = useState(0);

  const products = useQuery({
    queryKey: ['products', list.category, list.request],
    queryFn: () => fetchProducts(list.category),
  });

  // The selection follows the list: drop it once an answer arrives without it.
  if (selected && products.data && !products.data.some((p) => p.id === selected.id)) {
    setSelected(null);
  }

  const select = (id: number) => {
    const request = lastDetailRequest + 1;
    setLastDetailRequest(request);
    setSelected({ id, request });
  };

  const rows = products.data ?? [];

  return (
    <main>
      <nav>
        {CATEGORIES.map((category) => (
          <button
            key={category}
            type="button"
            data-testid={`category-${category}`}
            aria-pressed={category === list.category}
            onClick={() => {
              if (category !== list.category) {
                setList({ category, request: list.request + 1 });
              }
            }}
          >
            {category}
          </button>
        ))}
      </nav>

      <p data-testid="count">
        {rows.length} {rows.length === 1 ? 'product' : 'products'}
      </p>

      <div data-testid="list">
        {products.isError ? (
          `list error: ${products.error.message}`
        ) : !products.data ? (
          `loading ${list.category}`
        ) : rows.length === 0 ? (
          'no products'
        ) : (
          <ul>
            {rows.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  data-testid="product"
                  aria-current={p.id === selected?.id ? 'true' : undefined}
                  onClick={() => {
                    if (p.id !== selected?.id) select(p.id);
                  }}
                >
                  {p.title} {price(p.price)}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {products.isError && (
        <button
          type="button"
          data-testid="retry-list"
          onClick={() => setList({ category: list.category, request: list.request + 1 })}
        >
          Retry
        </button>
      )}

      {selected ? (
        <>
          <Detail key={selected.request} id={selected.id} request={selected.request} />
          <button type="button" data-testid="retry-detail" onClick={() => select(selected.id)}>
            Retry
          </button>
        </>
      ) : (
        <div data-testid="detail">select a product</div>
      )}
    </main>
  );
}

function Detail({ id, request }: { id: number; request: number }) {
  const product = useQuery({
    queryKey: ['product', id, request],
    queryFn: () => fetchProduct(id),
  });

  let content;
  if (product.isError) {
    content = `detail error: ${product.error.message}`;
  } else if (product.data === undefined) {
    content = `loading #${id}`;
  } else if (product.data === null) {
    content = `detail error: product #${id} not found`;
  } else {
    content = (
      <>
        <h2>{product.data.title}</h2>
        <p>{price(product.data.price)}</p>
        <p>{product.data.description}</p>
      </>
    );
  }
  return <div data-testid="detail">{content}</div>;
}
