import { useEffect, useState } from 'react';
import { fetchProduct, fetchProducts } from './api.js';
import type { Category, Product, ProductDetail } from './api.js';

// Each request is an object of its own. A answer is kept with the request object it answered, and it is shown
// only while that object is the current one, so an answer for an old category or an old selection never shows.
type ListRequest = { category: Category };
type ListOutcome = { ok: true; products: Product[] } | { ok: false; message: string };
type ListResult = { request: ListRequest; outcome: ListOutcome };

type Selection = { id: number };
type DetailOutcome =
  | { kind: 'product'; product: ProductDetail }
  | { kind: 'missing' }
  | { kind: 'error'; message: string };
type DetailResult = { selection: Selection; outcome: DetailOutcome };

const CATEGORIES: Category[] = ['all', 'mugs', 'shirts'];
const LABELS: Record<Category, string> = { all: 'All', mugs: 'Mugs', shirts: 'Shirts' };

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function formatPrice(value: number): string {
  return `R${value.toFixed(2)}`;
}

export default function App() {
  const [listRequest, setListRequest] = useState<ListRequest>({ category: 'all' });
  const [listResult, setListResult] = useState<ListResult | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [detailResult, setDetailResult] = useState<DetailResult | null>(null);

  useEffect(() => {
    let current = true;
    fetchProducts(listRequest.category).then(
      (products) => {
        if (!current) return;
        setListResult({ request: listRequest, outcome: { ok: true, products } });
        // the list now shows the rows of its category: a selected product that is not among them is dropped
        setSelection((s) => (s && products.some((p) => p.id === s.id) ? s : null));
      },
      (error: unknown) => {
        if (current) setListResult({ request: listRequest, outcome: { ok: false, message: messageOf(error) } });
      },
    );
    return () => {
      current = false;
    };
  }, [listRequest]);

  useEffect(() => {
    if (selection === null) return;
    let current = true;
    fetchProduct(selection.id).then(
      (product) => {
        if (current) {
          setDetailResult({
            selection,
            outcome: product === null ? { kind: 'missing' } : { kind: 'product', product },
          });
        }
      },
      (error: unknown) => {
        if (current) setDetailResult({ selection, outcome: { kind: 'error', message: messageOf(error) } });
      },
    );
    return () => {
      current = false;
    };
  }, [selection]);

  const listShown = listResult !== null && listResult.request === listRequest ? listResult.outcome : null;
  const products: Product[] = listShown !== null && listShown.ok ? listShown.products : [];
  const detailShown =
    selection !== null && detailResult !== null && detailResult.selection === selection ? detailResult.outcome : null;

  function chooseCategory(category: Category) {
    if (category !== listRequest.category) setListRequest({ category });
  }

  function retryList() {
    setListRequest({ category: listRequest.category });
  }

  function selectProduct(id: number) {
    setSelection((s) => (s !== null && s.id === id ? s : { id }));
  }

  function retryDetail() {
    if (selection !== null) setSelection({ id: selection.id });
  }

  let listBody;
  if (listShown === null) {
    listBody = <p>loading {listRequest.category}</p>;
  } else if (!listShown.ok) {
    listBody = <p>list error: {listShown.message}</p>;
  } else if (products.length === 0) {
    listBody = <p>no products</p>;
  } else {
    listBody = (
      <ul>
        {products.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              data-testid="product"
              aria-current={selection !== null && selection.id === p.id ? 'true' : undefined}
              onClick={() => selectProduct(p.id)}
            >
              {`${p.title} ${formatPrice(p.price)}`}
            </button>
          </li>
        ))}
      </ul>
    );
  }

  let detailBody;
  if (selection === null) {
    detailBody = <p>select a product</p>;
  } else if (detailShown === null) {
    detailBody = <p>loading #{selection.id}</p>;
  } else if (detailShown.kind === 'missing') {
    detailBody = <p>detail error: product #{selection.id} not found</p>;
  } else if (detailShown.kind === 'error') {
    detailBody = <p>detail error: {detailShown.message}</p>;
  } else {
    const { product } = detailShown;
    detailBody = (
      <>
        <h2>{product.title}</h2>
        <p>{formatPrice(product.price)}</p>
        <p>{product.description}</p>
      </>
    );
  }

  const count = products.length;

  return (
    <main>
      <h1>Product catalogue</h1>
      <nav>
        {CATEGORIES.map((c) => (
          <button
            key={c}
            type="button"
            data-testid={`category-${c}`}
            aria-pressed={listRequest.category === c}
            onClick={() => chooseCategory(c)}
          >
            {LABELS[c]}
          </button>
        ))}
      </nav>
      <section>
        <div data-testid="list">{listBody}</div>
        {listShown !== null && !listShown.ok && (
          <button type="button" data-testid="retry-list" onClick={retryList}>
            Retry
          </button>
        )}
        <p data-testid="count">{`${count} ${count === 1 ? 'product' : 'products'}`}</p>
      </section>
      <section>
        <div data-testid="detail">{detailBody}</div>
        {selection !== null && (
          <button type="button" data-testid="retry-detail" onClick={retryDetail}>
            Retry
          </button>
        )}
      </section>
    </main>
  );
}
