import { useEffect, useRef, useState } from 'react';
import { fetchProduct, fetchProducts } from './api.js';
import type { Category, Product, ProductDetail } from './api.js';

type Result<T> = { key: string; ok: true; value: T } | { key: string; ok: false; error: string };

type ListRequest = { category: Category; seq: number };
type Selection = { id: number; seq: number };

const CATEGORIES: Category[] = ['all', 'mugs', 'shirts'];

const price = (n: number) => `R${n.toFixed(2)}`;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

type InFlight<T> = { current: { key: string; promise: Promise<T> } | null };

/**
 * Starts the request for `key` once, even when StrictMode runs an effect twice: the same key reuses the
 * promise already in flight.
 */
function once<T>(slot: InFlight<T>, key: string, start: () => Promise<T>): Promise<T> {
  if (slot.current === null || slot.current.key !== key) {
    slot.current = { key, promise: start() };
  }
  return slot.current.promise;
}

const listKeyOf = (r: ListRequest) => `${r.category}:${r.seq}`;
const detailKeyOf = (s: Selection | null) => (s === null ? null : `${s.id}:${s.seq}`);

let nextSeq = 1;
const newSeq = () => nextSeq++;

export default function App() {
  const [listRequest, setListRequest] = useState<ListRequest>(() => ({ category: 'all', seq: 0 }));
  const [listResult, setListResult] = useState<Result<Product[]> | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [detailResult, setDetailResult] = useState<Result<ProductDetail | null> | null>(null);

  const listFlight = useRef<{ key: string; promise: Promise<Product[]> } | null>(null);
  const detailFlight = useRef<{ key: string; promise: Promise<ProductDetail | null> } | null>(null);

  const listKey = listKeyOf(listRequest);
  const detailKey = detailKeyOf(selection);

  useEffect(() => {
    let current = true;
    const listKey = listKeyOf(listRequest);
    once(listFlight, listKey, () => fetchProducts(listRequest.category)).then(
      (products) => {
        if (!current) return;
        setListResult({ key: listKey, ok: true, value: products });
        setSelection((s) => (s !== null && !products.some((p) => p.id === s.id) ? null : s));
      },
      (e: unknown) => {
        if (!current) return;
        setListResult({ key: listKey, ok: false, error: message(e) });
      },
    );
    return () => {
      current = false;
    };
  }, [listRequest]);

  useEffect(() => {
    const detailKey = detailKeyOf(selection);
    if (selection === null || detailKey === null) return;
    let current = true;
    const id = selection.id;
    once(detailFlight, detailKey, () => fetchProduct(id)).then(
      (detail) => {
        if (current) setDetailResult({ key: detailKey, ok: true, value: detail });
      },
      (e: unknown) => {
        if (current) setDetailResult({ key: detailKey, ok: false, error: message(e) });
      },
    );
    return () => {
      current = false;
    };
  }, [selection]);

  const list = listResult !== null && listResult.key === listKey ? listResult : null;
  const rows = list !== null && list.ok ? list.value : [];
  const detail = detailResult !== null && detailResult.key === detailKey ? detailResult : null;

  const chooseCategory = (category: Category) => {
    if (category === listRequest.category) return;
    setListRequest({ category, seq: newSeq() });
  };
  const retryList = () => setListRequest({ category: listRequest.category, seq: newSeq() });
  const select = (id: number) => {
    if (selection !== null && selection.id === id) return;
    setSelection({ id, seq: newSeq() });
  };
  const retryDetail = () => {
    if (selection !== null) setSelection({ id: selection.id, seq: newSeq() });
  };

  return (
    <main>
      <h1>Products</h1>
      <nav aria-label="Category">
        {CATEGORIES.map((c) => (
          <button
            key={c}
            type="button"
            data-testid={`category-${c}`}
            aria-pressed={c === listRequest.category}
            onClick={() => chooseCategory(c)}
          >
            {c}
          </button>
        ))}
      </nav>

      <section>
        <div data-testid="list">
          {list === null ? (
            <p>loading {listRequest.category}</p>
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
                    aria-current={selection !== null && selection.id === p.id ? 'true' : undefined}
                    onClick={() => select(p.id)}
                  >
                    {p.title} {price(p.price)}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        {list !== null && !list.ok && (
          <button type="button" data-testid="retry-list" onClick={retryList}>
            retry
          </button>
        )}
        <p data-testid="count">
          {rows.length} {rows.length === 1 ? 'product' : 'products'}
        </p>
      </section>

      <section>
        <div data-testid="detail">
          {selection === null ? (
            <p>select a product</p>
          ) : detail === null ? (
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
        </div>
        {selection !== null && (
          <button type="button" data-testid="retry-detail" onClick={retryDetail}>
            retry
          </button>
        )}
      </section>
    </main>
  );
}
