import { useEffect, useRef, useState } from 'react';
import { fetchProduct, fetchProducts } from './api.js';
import type { Category, Product, ProductDetail } from './api.js';

type ListState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ok'; products: Product[] };

type DetailState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ok'; product: ProductDetail };

const CATEGORIES: Category[] = ['all', 'mugs', 'shirts'];

const price = (n: number) => `R${n.toFixed(2)}`;
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function App() {
  const [category, setCategory] = useState<Category>('all');
  const [list, setList] = useState<ListState>({ status: 'loading' });
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<DetailState>({ status: 'loading' });

  // Tokens of the latest request of each kind: an answer to an older one is dropped.
  const listToken = useRef(0);
  const detailToken = useRef(0);
  // Mirrors `selectedId` for use inside async callbacks; written only in handlers.
  const selectedRef = useRef<number | null>(null);
  const started = useRef(false);

  function clearSelection() {
    detailToken.current++;
    selectedRef.current = null;
    setSelectedId(null);
  }

  function loadList(cat: Category) {
    const token = ++listToken.current;
    setList({ status: 'loading' });
    fetchProducts(cat).then(
      (products) => {
        if (token !== listToken.current) return;
        setList({ status: 'ok', products });
        const sel = selectedRef.current;
        if (sel !== null && !products.some((p) => p.id === sel)) clearSelection();
      },
      (e: unknown) => {
        if (token !== listToken.current) return;
        setList({ status: 'error', message: messageOf(e) });
      },
    );
  }

  function loadDetail(id: number) {
    const token = ++detailToken.current;
    setDetail({ status: 'loading' });
    fetchProduct(id).then(
      (product) => {
        if (token !== detailToken.current) return;
        if (product === null) setDetail({ status: 'error', message: `product #${id} not found` });
        else setDetail({ status: 'ok', product });
      },
      (e: unknown) => {
        if (token !== detailToken.current) return;
        setDetail({ status: 'error', message: messageOf(e) });
      },
    );
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    loadList('all');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function chooseCategory(cat: Category) {
    if (cat === category) return;
    setCategory(cat);
    loadList(cat);
  }

  function select(id: number) {
    if (id === selectedRef.current) return;
    selectedRef.current = id;
    setSelectedId(id);
    loadDetail(id);
  }

  const rows = list.status === 'ok' ? list.products : [];
  const n = rows.length;

  return (
    <main>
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
        <p data-testid="count">
          {n} {n === 1 ? 'product' : 'products'}
        </p>
        <div data-testid="list">
          {list.status === 'loading' && <p>loading {category}</p>}
          {list.status === 'error' && <p>list error: {list.message}</p>}
          {list.status === 'ok' &&
            (n === 0 ? (
              <p>no products</p>
            ) : (
              <ul>
                {rows.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      data-testid="product"
                      aria-current={p.id === selectedId ? 'true' : undefined}
                      onClick={() => select(p.id)}
                    >
                      {p.title} {price(p.price)}
                    </button>
                  </li>
                ))}
              </ul>
            ))}
        </div>
        {list.status === 'error' && (
          <button type="button" data-testid="retry-list" onClick={() => loadList(category)}>
            retry
          </button>
        )}
      </section>

      <section>
        <div data-testid="detail">
          {selectedId === null ? (
            <p>select a product</p>
          ) : detail.status === 'loading' ? (
            <p>loading #{selectedId}</p>
          ) : detail.status === 'error' ? (
            <p>detail error: {detail.message}</p>
          ) : (
            <article>
              <h2>{detail.product.title}</h2>
              <p>{price(detail.product.price)}</p>
              <p>{detail.product.description}</p>
            </article>
          )}
        </div>
        {selectedId !== null && (
          <button type="button" data-testid="retry-detail" onClick={() => loadDetail(selectedId)}>
            retry
          </button>
        )}
      </section>
    </main>
  );
}
