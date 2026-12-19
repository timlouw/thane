import { useEffect, useState } from 'react';
import { fetchProduct, fetchProducts } from './api.js';
import type { Category, Product, ProductDetail } from './api.js';

type ListReq = { category: Category; seq: number };
type ListRes = { seq: number; rows: Product[] | null; error: string | null };
type Sel = { id: number; seq: number };
type DetRes = { seq: number; item: ProductDetail | null; error: string | null };

const categories: Category[] = ['all', 'mugs', 'shirts'];
const price = (n: number) => `R${n.toFixed(2)}`;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function App() {
  const [listReq, setListReq] = useState<ListReq>({ category: 'all', seq: 0 });
  const [listRes, setListRes] = useState<ListRes | null>(null);
  const [sel, setSel] = useState<Sel | null>(null);
  const [detRes, setDetRes] = useState<DetRes | null>(null);
  const [counter, setCounter] = useState(1);

  useEffect(() => {
    let live = true;
    fetchProducts(listReq.category).then(
      (rows) => {
        if (!live) return;
        setListRes({ seq: listReq.seq, rows, error: null });
        setSel((prev) => (prev && !rows.some((r) => r.id === prev.id) ? null : prev));
      },
      (e: unknown) => {
        if (!live) return;
        setListRes({ seq: listReq.seq, rows: null, error: message(e) });
      },
    );
    return () => {
      live = false;
    };
  }, [listReq]);

  const selId = sel ? sel.id : null;
  const selSeq = sel ? sel.seq : null;
  useEffect(() => {
    if (selId === null || selSeq === null) return;
    let live = true;
    fetchProduct(selId).then(
      (item) => {
        if (live) setDetRes({ seq: selSeq, item, error: null });
      },
      (e: unknown) => {
        if (live) setDetRes({ seq: selSeq, item: null, error: message(e) });
      },
    );
    return () => {
      live = false;
    };
  }, [selId, selSeq]);

  const listCurrent = listRes !== null && listRes.seq === listReq.seq;
  const rows = listCurrent && listRes.rows ? listRes.rows : [];
  const listError = listCurrent ? listRes.error : null;
  const listLoading = !listCurrent;

  const changeCategory = (category: Category) => {
    if (category === listReq.category) return;
    setListReq({ category, seq: counter });
    setCounter(counter + 1);
  };
  const retryList = () => {
    setListReq({ category: listReq.category, seq: counter });
    setCounter(counter + 1);
  };
  const select = (id: number) => {
    if (sel && sel.id === id) return;
    setSel({ id, seq: counter });
    setCounter(counter + 1);
  };
  const retryDetail = () => {
    if (!sel) return;
    setSel({ id: sel.id, seq: counter });
    setCounter(counter + 1);
  };

  let detail;
  if (!sel) {
    detail = <p>select a product</p>;
  } else if (!detRes || detRes.seq !== sel.seq) {
    detail = <p>loading #{sel.id}</p>;
  } else if (detRes.error !== null) {
    detail = <p>detail error: {detRes.error}</p>;
  } else if (detRes.item === null) {
    detail = <p>detail error: product #{sel.id} not found</p>;
  } else {
    detail = (
      <div>
        <h2>{detRes.item.title}</h2>
        <p>{price(detRes.item.price)}</p>
        <p>{detRes.item.description}</p>
      </div>
    );
  }

  return (
    <div>
      <div>
        {categories.map((c) => (
          <button key={c} data-testid={`category-${c}`} onClick={() => changeCategory(c)}>
            {c}
          </button>
        ))}
      </div>
      <div data-testid="list">
        {listLoading ? (
          <p>loading {listReq.category}</p>
        ) : listError !== null ? (
          <div>
            <p>list error: {listError}</p>
            <button data-testid="retry-list" onClick={retryList}>
              retry
            </button>
          </div>
        ) : rows.length === 0 ? (
          <p>no products</p>
        ) : (
          <ul>
            {rows.map((p) => (
              <li
                key={p.id}
                data-testid="product"
                aria-current={sel && sel.id === p.id ? 'true' : undefined}
                onClick={() => select(p.id)}
              >
                {p.title} {price(p.price)}
              </li>
            ))}
          </ul>
        )}
      </div>
      <p data-testid="count">
        {rows.length} {rows.length === 1 ? 'product' : 'products'}
      </p>
      <div data-testid="detail">
        {detail}
        {sel && (
          <button data-testid="retry-detail" onClick={retryDetail}>
            retry
          </button>
        )}
      </div>
    </div>
  );
}
