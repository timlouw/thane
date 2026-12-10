import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { fetchProduct, fetchProducts } from './api.js';
import type { Category, Product, ProductDetail } from './api.js';

const CATEGORIES: Category[] = ['all', 'mugs', 'shirts'];

/** One request: a new object each time the question is asked, so a retry is a new request. */
type ListRequest = { category: Category };
type DetailRequest = { id: number };

type ListResult =
  | { request: ListRequest; ok: true; products: Product[] }
  | { request: ListRequest; ok: false; message: string };
type DetailResult =
  | { request: DetailRequest; ok: true; product: ProductDetail | null }
  | { request: DetailRequest; ok: false; message: string };

const price = (n: number) => `R${n.toFixed(2)}`;
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function App() {
  const [listRequest, setListRequest] = useState<ListRequest>(() => ({ category: 'all' }));
  const [listResult, setListResult] = useState<ListResult | null>(null);
  const [detailRequest, setDetailRequest] = useState<DetailRequest | null>(null);
  const [detailResult, setDetailResult] = useState<DetailResult | null>(null);

  // The promise of the request being asked, so that an effect run twice (StrictMode) asks only once.
  const listFlight = useRef<{ request: ListRequest; promise: Promise<Product[]> } | null>(null);
  const detailFlight = useRef<{ request: DetailRequest; promise: Promise<ProductDetail | null> } | null>(null);

  useEffect(() => {
    let active = true;
    let flight = listFlight.current;
    if (!flight || flight.request !== listRequest) {
      flight = { request: listRequest, promise: fetchProducts(listRequest.category) };
      listFlight.current = flight;
    }
    flight.promise.then(
      (products) => {
        if (!active) return;
        setListResult({ request: listRequest, ok: true, products });
        // The selection follows the list: a product not among the rows shown is no longer selected.
        setDetailRequest((current) =>
          current && !products.some((p) => p.id === current.id) ? null : current,
        );
      },
      (e: unknown) => {
        if (!active) return;
        setListResult({ request: listRequest, ok: false, message: messageOf(e) });
      },
    );
    return () => {
      active = false;
    };
  }, [listRequest]);

  useEffect(() => {
    if (!detailRequest) return;
    let active = true;
    let flight = detailFlight.current;
    if (!flight || flight.request !== detailRequest) {
      flight = { request: detailRequest, promise: fetchProduct(detailRequest.id) };
      detailFlight.current = flight;
    }
    flight.promise.then(
      (product) => {
        if (active) setDetailResult({ request: detailRequest, ok: true, product });
      },
      (e: unknown) => {
        if (active) setDetailResult({ request: detailRequest, ok: false, message: messageOf(e) });
      },
    );
    return () => {
      active = false;
    };
  }, [detailRequest]);

  const category = listRequest.category;
  const list = listResult && listResult.request === listRequest ? listResult : null;
  const rows = list && list.ok ? list.products : [];
  const selectedId = detailRequest ? detailRequest.id : null;
  const detail = detailResult && detailResult.request === detailRequest ? detailResult : null;

  const chooseCategory = (next: Category) => {
    if (next === category) return;
    setListRequest({ category: next });
  };
  const retryList = () => setListRequest({ category });
  const select = (id: number) => {
    if (id === selectedId) return;
    setDetailRequest({ id });
  };
  const retryDetail = () => {
    if (selectedId !== null) setDetailRequest({ id: selectedId });
  };

  let listBody: ReactNode;
  if (!list) listBody = <p>loading {category}</p>;
  else if (!list.ok) listBody = <p>list error: {list.message}</p>;
  else if (list.products.length === 0) listBody = <p>no products</p>;
  else
    listBody = (
      <ul>
        {list.products.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              data-testid="product"
              aria-current={p.id === selectedId ? 'true' : undefined}
              onClick={() => select(p.id)}
            >
              {`${p.title} ${price(p.price)}`}
            </button>
          </li>
        ))}
      </ul>
    );

  let detailBody: ReactNode;
  if (selectedId === null) detailBody = <p>select a product</p>;
  else if (!detail) detailBody = <p>loading #{selectedId}</p>;
  else if (!detail.ok) detailBody = <p>detail error: {detail.message}</p>;
  else if (detail.product === null) detailBody = <p>detail error: product #{selectedId} not found</p>;
  else
    detailBody = (
      <article>
        <h2>{detail.product.title}</h2>
        <p>{price(detail.product.price)}</p>
        <p>{detail.product.description}</p>
      </article>
    );

  const n = rows.length;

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
      <section>
        <div data-testid="list">{listBody}</div>
        {list && !list.ok && (
          <button type="button" data-testid="retry-list" onClick={retryList}>
            retry
          </button>
        )}
        <p data-testid="count">{`${n} ${n === 1 ? 'product' : 'products'}`}</p>
      </section>
      <section>
        <div data-testid="detail">{detailBody}</div>
        {selectedId !== null && (
          <button type="button" data-testid="retry-detail" onClick={retryDetail}>
            retry
          </button>
        )}
      </section>
    </main>
  );
}
