import { useState } from 'react';
import { fetchProduct, fetchProducts, type Category } from './api.js';
import { useAnswer } from './useAnswer';

const CATEGORIES: Category[] = ['all', 'mugs', 'shirts'];

const formatPrice = (price: number) => `R${price.toFixed(2)}`;

const askList = (request: { category: Category }) => fetchProducts(request.category);
const askDetail = (request: { id: number }) => fetchProduct(request.id);

export default function App() {
  // A new object is a new request: a category change and a retry each make one.
  const [listRequest, setListRequest] = useState<{ category: Category }>({ category: 'all' });
  // The selected product is the one the detail request asks for.
  const [selection, setSelection] = useState<{ id: number } | null>(null);

  const list = useAnswer(listRequest, askList);
  const detail = useAnswer(selection, askDetail);

  const products = list.status === 'ok' ? list.value : [];

  // Rows that lack the selected product end the selection (adjusted during render).
  if (selection && list.status === 'ok' && !products.some((p) => p.id === selection.id)) {
    setSelection(null);
  }

  const { category } = listRequest;

  return (
    <main>
      <h1>Product catalogue</h1>

      <nav aria-label="Category">
        {CATEGORIES.map((c) => (
          <button
            key={c}
            type="button"
            data-testid={`category-${c}`}
            aria-pressed={c === category}
            onClick={() => {
              if (c !== category) setListRequest({ category: c });
            }}
          >
            {c}
          </button>
        ))}
      </nav>

      <p data-testid="count">
        {products.length} {products.length === 1 ? 'product' : 'products'}
      </p>

      <div data-testid="list">
        {list.status === 'loading' && `loading ${category}`}
        {list.status === 'error' && `list error: ${list.message}`}
        {list.status === 'ok' && products.length === 0 && 'no products'}
        {products.length > 0 && (
          <ul>
            {products.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  data-testid="product"
                  aria-current={selection?.id === p.id ? 'true' : undefined}
                  onClick={() => {
                    if (selection?.id !== p.id) setSelection({ id: p.id });
                  }}
                >
                  {`${p.title} ${formatPrice(p.price)}`}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {list.status === 'error' && (
        <button type="button" data-testid="retry-list" onClick={() => setListRequest({ category })}>
          Retry
        </button>
      )}

      <section data-testid="detail">
        {!selection ? (
          'select a product'
        ) : detail.status === 'loading' ? (
          `loading #${selection.id}`
        ) : detail.status === 'error' ? (
          `detail error: ${detail.message}`
        ) : detail.value === null ? (
          `detail error: product #${selection.id} not found`
        ) : (
          <>
            <h2>{detail.value.title}</h2>
            <p>{formatPrice(detail.value.price)}</p>
            <p>{detail.value.description}</p>
          </>
        )}
      </section>
      {selection && (
        <button
          type="button"
          data-testid="retry-detail"
          onClick={() => setSelection({ id: selection.id })}
        >
          Retry
        </button>
      )}
    </main>
  );
}
