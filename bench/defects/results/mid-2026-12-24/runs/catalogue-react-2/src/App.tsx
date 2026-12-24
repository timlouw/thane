import { useState } from 'react';
import { fetchProduct, fetchProducts, type Category, type Product } from './api.js';
import { useRequest } from './useRequest';

const CATEGORIES: Category[] = ['all', 'mugs', 'shirts'];

const price = (amount: number) => `R${amount.toFixed(2)}`;

export default function App() {
  // Each object is one question to the backend: replacing it asks again.
  const [listRequest, setListRequest] = useState<{ category: Category }>({ category: 'all' });
  const [selection, setSelection] = useState<{ id: number } | null>(null);

  const list = useRequest(
    listRequest,
    ({ category }) => fetchProducts(category),
    // The selection follows the list: it is dropped when the rows that arrive do not include it.
    (rows: Product[]) =>
      setSelection((current) => (current && rows.some((row) => row.id === current.id) ? current : null)),
  );
  const detail = useRequest(selection, ({ id }) => fetchProduct(id));

  const { category } = listRequest;
  const rows = list?.ok ? list.value : [];

  return (
    <main>
      <nav>
        {CATEGORIES.map((name) => (
          <button
            key={name}
            type="button"
            data-testid={`category-${name}`}
            aria-pressed={name === category}
            onClick={() => {
              if (name !== category) setListRequest({ category: name });
            }}
          >
            {name}
          </button>
        ))}
      </nav>

      <p data-testid="count">
        {rows.length} {rows.length === 1 ? 'product' : 'products'}
      </p>

      <section data-testid="list">
        {list === null ? (
          <p>loading {category}</p>
        ) : !list.ok ? (
          <>
            <p>list error: {list.message}</p>
            <button type="button" data-testid="retry-list" onClick={() => setListRequest({ category })}>
              retry
            </button>
          </>
        ) : rows.length === 0 ? (
          <p>no products</p>
        ) : (
          <ul>
            {rows.map((row) => (
              <li key={row.id}>
                <button
                  type="button"
                  data-testid="product"
                  aria-current={selection?.id === row.id ? 'true' : undefined}
                  onClick={() => {
                    if (selection?.id !== row.id) setSelection({ id: row.id });
                  }}
                >
                  {row.title} {price(row.price)}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section data-testid="detail">
        {selection === null ? (
          <p>select a product</p>
        ) : (
          <>
            {detail === null ? (
              <p>loading #{selection.id}</p>
            ) : !detail.ok ? (
              <p>detail error: {detail.message}</p>
            ) : detail.value === null ? (
              <p>detail error: product #{selection.id} not found</p>
            ) : (
              <>
                <h2>{detail.value.title}</h2>
                <p>{price(detail.value.price)}</p>
                <p>{detail.value.description}</p>
              </>
            )}
            <button type="button" data-testid="retry-detail" onClick={() => setSelection({ id: selection.id })}>
              retry
            </button>
          </>
        )}
      </section>
    </main>
  );
}
