import { useEffect, useRef, useState } from 'react';
import { fetchProduct, fetchProducts } from './api.js';
import type { Category, Product, ProductDetail } from './api.js';

/** One ask of the list: a new object each time the list must be (re)asked. */
type ListRequest = { category: Category };
/** One ask of the detail: a new object each time the detail must be (re)asked. */
type DetailRequest = { id: number };

type Outcome<R, T> = { request: R; ok: true; value: T } | { request: R; ok: false; error: string };

const CATEGORIES: Category[] = ['all', 'mugs', 'shirts'];

const price = (n: number) => `R${n.toFixed(2)}`;
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function App() {
  const [listRequest, setListRequest] = useState<ListRequest>(() => ({ category: 'all' }));
  const [listOutcome, setListOutcome] = useState<Outcome<ListRequest, Product[]> | null>(null);
  const [selection, setSelection] = useState<DetailRequest | null>(null);
  const [detailOutcome, setDetailOutcome] = useState<Outcome<DetailRequest, ProductDetail | null> | null>(null);

  // The promise of the current ask, kept so that an effect run again for the same ask (StrictMode) does not ask twice.
  const listAsk = useRef<{ request: ListRequest; promise: Promise<Product[]> } | null>(null);
  const detailAsk = useRef<{ request: DetailRequest; promise: Promise<ProductDetail | null> } | null>(null);

  useEffect(() => {
    let active = true;
    let ask = listAsk.current;
    if (!ask || ask.request !== listRequest) {
      ask = { request: listRequest, promise: fetchProducts(listRequest.category) };
      listAsk.current = ask;
    }
    ask.promise.then(
      (products) => {
        if (!active) return;
        setListOutcome({ request: listRequest, ok: true, value: products });
        // The selection follows the list: a product the list does not show is no longer selected.
        setSelection((sel) => (sel && !products.some((p) => p.id === sel.id) ? null : sel));
      },
      (e: unknown) => {
        if (!active) return;
        setListOutcome({ request: listRequest, ok: false, error: messageOf(e) });
      },
    );
    return () => {
      active = false;
    };
  }, [listRequest]);

  useEffect(() => {
    if (!selection) return;
    let active = true;
    let ask = detailAsk.current;
    if (!ask || ask.request !== selection) {
      ask = { request: selection, promise: fetchProduct(selection.id) };
      detailAsk.current = ask;
    }
    ask.promise.then(
      (detail) => {
        if (active) setDetailOutcome({ request: selection, ok: true, value: detail });
      },
      (e: unknown) => {
        if (active) setDetailOutcome({ request: selection, ok: false, error: messageOf(e) });
      },
    );
    return () => {
      active = false;
    };
  }, [selection]);

  const category = listRequest.category;
  const list = listOutcome && listOutcome.request === listRequest ? listOutcome : null;
  const rows = list && list.ok ? list.value : [];
  const detail = selection && detailOutcome && detailOutcome.request === selection ? detailOutcome : null;

  const chooseCategory = (next: Category) => {
    if (next !== category) setListRequest({ category: next });
  };
  const select = (id: number) => {
    if (selection?.id !== id) setSelection({ id });
  };

  return (
    <main>
      <h1>Products</h1>
      <nav>
        {CATEGORIES.map((c) => (
          <button
            key={c}
            type="button"
            data-testid={`category-${c}`}
            aria-pressed={c === category}
            onClick={() => chooseCategory(c)}
          >
            {c}
          </button>
        ))}
      </nav>

      <p data-testid="count">
        {rows.length} {rows.length === 1 ? 'product' : 'products'}
      </p>

      <section data-testid="list">
        {!list ? (
          <p>loading {category}</p>
        ) : !list.ok ? (
          <p>list error: {list.error}</p>
        ) : rows.length === 0 ? (
          <p>no products</p>
        ) : (
          <ul>
            {rows.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  data-testid="product"
                  aria-current={selection?.id === p.id ? 'true' : undefined}
                  onClick={() => select(p.id)}
                >
                  {p.title} {price(p.price)}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {list && !list.ok && (
        <button type="button" data-testid="retry-list" onClick={() => setListRequest({ category })}>
          retry list
        </button>
      )}

      <section data-testid="detail">
        {!selection ? (
          <p>select a product</p>
        ) : !detail ? (
          <p>loading #{selection.id}</p>
        ) : !detail.ok ? (
          <p>detail error: {detail.error}</p>
        ) : detail.value === null ? (
          <p>detail error: product #{selection.id} not found</p>
        ) : (
          <article>
            <h2>{detail.value.title}</h2>
            <p>{price(detail.value.price)}</p>
            <p>{detail.value.description}</p>
          </article>
        )}
      </section>
      {selection && (
        <button type="button" data-testid="retry-detail" onClick={() => setSelection({ id: selection.id })}>
          retry detail
        </button>
      )}
    </main>
  );
}
