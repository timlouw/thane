import { useEffect, useRef, useState } from 'react';
import { fetchProduct, fetchProducts, type Category, type Product, type ProductDetail } from './api.js';

type Outcome<T> = { ok: true; value: T } | { ok: false; message: string };

/** One request for the list. A new object is a new request, so a retry is a new object with a higher attempt. */
type ListRequest = { category: Category; attempt: number };
/** One request for a product's detail, the selection itself. */
type Selection = { id: number; attempt: number };

type ListResult = { req: ListRequest; outcome: Outcome<Product[]> };
type DetailResult = { req: Selection; outcome: Outcome<ProductDetail | null> };

const CATEGORIES: Category[] = ['all', 'mugs', 'shirts'];
const LABELS: Record<Category, string> = { all: 'All', mugs: 'Mugs', shirts: 'Shirts' };

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const price = (n: number): string => `R${n.toFixed(2)}`;

export default function App() {
  const [listReq, setListReq] = useState<ListRequest>({ category: 'all', attempt: 0 });
  const [listResult, setListResult] = useState<ListResult | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [detailResult, setDetailResult] = useState<DetailResult | null>(null);

  // Each request is started once (StrictMode runs effects twice); the latest request is tracked so that an
  // answer for a request that is no longer current is ignored.
  const listStarted = useRef<ListRequest | null>(null);
  const latestList = useRef<ListRequest | null>(null);
  const detailStarted = useRef<Selection | null>(null);
  const latestDetail = useRef<Selection | null>(null);

  useEffect(() => {
    latestList.current = listReq;
    if (listStarted.current === listReq) return;
    listStarted.current = listReq;
    const req = listReq;
    const settle = (outcome: Outcome<Product[]>) => {
      if (latestList.current !== req) return;
      setListResult({ req, outcome });
      if (outcome.ok) {
        // The selection follows the list: a selected product that is not among the shown rows is dropped.
        const shown = outcome.value;
        setSelection((prev) => (prev && !shown.some((p) => p.id === prev.id) ? null : prev));
      }
    };
    fetchProducts(req.category).then(
      (value) => settle({ ok: true, value }),
      (e: unknown) => settle({ ok: false, message: messageOf(e) }),
    );
  }, [listReq]);

  useEffect(() => {
    latestDetail.current = selection;
    if (!selection || detailStarted.current === selection) return;
    detailStarted.current = selection;
    const req = selection;
    const settle = (outcome: Outcome<ProductDetail | null>) => {
      if (latestDetail.current !== req) return;
      setDetailResult({ req, outcome });
    };
    fetchProduct(req.id).then(
      (value) => settle({ ok: true, value }),
      (e: unknown) => settle({ ok: false, message: messageOf(e) }),
    );
  }, [selection]);

  const chooseCategory = (category: Category) =>
    setListReq((prev) => (prev.category === category ? prev : { category, attempt: 0 }));
  const retryList = () => setListReq((prev) => ({ category: prev.category, attempt: prev.attempt + 1 }));
  const selectProduct = (id: number) => setSelection((prev) => (prev?.id === id ? prev : { id, attempt: 0 }));
  const retryDetail = () => setSelection((prev) => (prev ? { id: prev.id, attempt: prev.attempt + 1 } : null));

  // What is shown: an answer only counts for the request it was asked for.
  const listView = listResult && listResult.req === listReq ? listResult.outcome : null;
  const rows: Product[] = listView?.ok ? listView.value : [];
  const detailView = selection && detailResult && detailResult.req === selection ? detailResult.outcome : null;

  let listStatus;
  if (listView === null) {
    listStatus = <p>{`loading ${listReq.category}`}</p>;
  } else if (!listView.ok) {
    listStatus = <p>{`list error: ${listView.message}`}</p>;
  } else if (rows.length === 0) {
    listStatus = <p>no products</p>;
  } else {
    listStatus = (
      <ul>
        {rows.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              data-testid="product"
              aria-current={selection?.id === p.id ? 'true' : undefined}
              onClick={() => selectProduct(p.id)}
            >
              {`${p.title} ${price(p.price)}`}
            </button>
          </li>
        ))}
      </ul>
    );
  }

  let detailBody;
  if (selection === null) {
    detailBody = <p>select a product</p>;
  } else if (detailView === null) {
    detailBody = <p>{`loading #${selection.id}`}</p>;
  } else if (!detailView.ok) {
    detailBody = <p>{`detail error: ${detailView.message}`}</p>;
  } else if (detailView.value === null) {
    detailBody = <p>{`detail error: product #${selection.id} not found`}</p>;
  } else {
    const product = detailView.value;
    detailBody = (
      <>
        <h2>{product.title}</h2>
        <p>{price(product.price)}</p>
        <p>{product.description}</p>
      </>
    );
  }

  const count = rows.length;

  return (
    <main>
      <h1>Product catalogue</h1>
      <nav>
        {CATEGORIES.map((c) => (
          <button
            key={c}
            type="button"
            data-testid={`category-${c}`}
            aria-pressed={listReq.category === c}
            onClick={() => chooseCategory(c)}
          >
            {LABELS[c]}
          </button>
        ))}
      </nav>
      <div className="layout">
        <section>
          <p data-testid="count">{`${count} ${count === 1 ? 'product' : 'products'}`}</p>
          <div data-testid="list">{listStatus}</div>
          {listView !== null && !listView.ok && (
            <button type="button" data-testid="retry-list" onClick={retryList}>
              Retry
            </button>
          )}
        </section>
        <section>
          <div data-testid="detail">{detailBody}</div>
          {selection !== null && (
            <button type="button" data-testid="retry-detail" onClick={retryDetail}>
              Retry
            </button>
          )}
        </section>
      </div>
    </main>
  );
}
