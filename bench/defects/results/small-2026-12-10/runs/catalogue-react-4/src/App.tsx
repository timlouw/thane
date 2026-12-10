import { useState, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { fetchProduct, fetchProducts, type Category } from './api.js';

// Answers are kept only while they are on screen: a category or product that is left and come back to is asked again.
const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false, gcTime: 0, refetchOnWindowFocus: false },
  },
});

const CATEGORIES: { value: Category; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'mugs', label: 'Mugs' },
  { value: 'shirts', label: 'Shirts' },
];

const price = (amount: number) => `R${amount.toFixed(2)}`;

function Detail({ id }: { id: number }) {
  const query = useQuery({ queryKey: ['product', id], queryFn: () => fetchProduct(id) });

  let body: ReactNode;
  if (query.isFetching) {
    body = <p>{`loading #${id}`}</p>;
  } else if (query.isError) {
    body = <p>{`detail error: ${query.error.message}`}</p>;
  } else if (query.data === null) {
    body = <p>{`detail error: product #${id} not found`}</p>;
  } else if (query.data) {
    body = (
      <>
        <h2>{query.data.title}</h2>
        <p>{price(query.data.price)}</p>
        <p>{query.data.description}</p>
      </>
    );
  }

  return (
    <div data-testid="detail">
      {body}
      <button data-testid="retry-detail" onClick={() => void query.refetch()}>
        Retry
      </button>
    </div>
  );
}

function Catalogue() {
  const [category, setCategory] = useState<Category>('all');
  const [selected, setSelected] = useState<number | null>(null);

  const list = useQuery({ queryKey: ['products', category], queryFn: () => fetchProducts(category) });

  // The rows shown now: none while loading or after a failure.
  const rows = list.isSuccess && !list.isFetching ? list.data : undefined;

  // Once the list shows its rows, a selection that is not among them is dropped.
  if (rows && selected !== null && !rows.some((product) => product.id === selected)) {
    setSelected(null);
  }

  let listBody: ReactNode;
  if (list.isFetching) {
    listBody = <p>{`loading ${category}`}</p>;
  } else if (list.isError) {
    listBody = (
      <>
        <p>{`list error: ${list.error.message}`}</p>
        <button data-testid="retry-list" onClick={() => void list.refetch()}>
          Retry
        </button>
      </>
    );
  } else if (!rows || rows.length === 0) {
    listBody = <p>no products</p>;
  } else {
    listBody = (
      <ul>
        {rows.map((product) => (
          <li key={product.id}>
            <button
              data-testid="product"
              aria-current={product.id === selected ? 'true' : undefined}
              onClick={() => setSelected(product.id)}
            >
              {`${product.title} ${price(product.price)}`}
            </button>
          </li>
        ))}
      </ul>
    );
  }

  const count = rows?.length ?? 0;

  return (
    <main>
      <nav>
        {CATEGORIES.map((item) => (
          <button
            key={item.value}
            data-testid={`category-${item.value}`}
            onClick={() => setCategory(item.value)}
          >
            {item.label}
          </button>
        ))}
      </nav>
      <section data-testid="list">{listBody}</section>
      <p data-testid="count">{`${count} ${count === 1 ? 'product' : 'products'}`}</p>
      {selected === null ? (
        <div data-testid="detail">
          <p>select a product</p>
        </div>
      ) : (
        <Detail key={selected} id={selected} />
      )}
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
