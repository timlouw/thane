import { useEffect, useState } from 'react';
import { fetchProduct, fetchProducts } from './api.js';
import type { Category, Product, ProductDetail } from './api.js';

type Result<T> = { seq: number; value: T | null; error: string | null };

const money = (n: number) => 'R' + n.toFixed(2);
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function App() {
  const [category, setCategory] = useState<Category>('all');
  const [listSeq, setListSeq] = useState(1);
  const [list, setList] = useState<Result<Product[]> | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detailSeq, setDetailSeq] = useState(1);
  const [detail, setDetail] = useState<Result<ProductDetail | null> | null>(null);

  useEffect(() => {
    let live = true;
    fetchProducts(category).then(
      (value) => {
        if (live) setList({ seq: listSeq, value, error: null });
      },
      (e: unknown) => {
        if (live) setList({ seq: listSeq, value: null, error: message(e) });
      },
    );
    return () => {
      live = false;
    };
  }, [category, listSeq]);

  useEffect(() => {
    if (selectedId === null) return;
    let live = true;
    fetchProduct(selectedId).then(
      (value) => {
        if (live) setDetail({ seq: detailSeq, value, error: null });
      },
      (e: unknown) => {
        if (live) setDetail({ seq: detailSeq, value: null, error: message(e) });
      },
    );
    return () => {
      live = false;
    };
  }, [selectedId, detailSeq]);

  const listCurrent = list !== null && list.seq === listSeq ? list : null;
  const rows = listCurrent && listCurrent.error === null ? (listCurrent.value ?? []) : [];

  if (
    selectedId !== null &&
    listCurrent !== null &&
    listCurrent.error === null &&
    !rows.some((p) => p.id === selectedId)
  ) {
    setSelectedId(null);
  }

  const detailCurrent = detail !== null && detail.seq === detailSeq ? detail : null;

  const chooseCategory = (c: Category) => {
    if (c === category) return;
    setCategory(c);
    setListSeq((s) => s + 1);
  };

  const select = (id: number) => {
    if (id === selectedId) return;
    setSelectedId(id);
    setDetailSeq((s) => s + 1);
  };

  let listView;
  if (listCurrent === null) {
    listView = <div>loading {category}</div>;
  } else if (listCurrent.error !== null) {
    listView = (
      <div>
        <div>list error: {listCurrent.error}</div>
        <button data-testid="retry-list" onClick={() => setListSeq((s) => s + 1)}>
          retry
        </button>
      </div>
    );
  } else if (rows.length === 0) {
    listView = <div>no products</div>;
  } else {
    listView = (
      <ul>
        {rows.map((p) => (
          <li
            key={p.id}
            data-testid="product"
            aria-current={p.id === selectedId ? 'true' : undefined}
            onClick={() => select(p.id)}
          >
            {p.title} {money(p.price)}
          </li>
        ))}
      </ul>
    );
  }

  let detailView;
  if (selectedId === null) {
    detailView = <div>select a product</div>;
  } else {
    let body;
    if (detailCurrent === null) {
      body = <div>loading #{selectedId}</div>;
    } else if (detailCurrent.error !== null) {
      body = <div>detail error: {detailCurrent.error}</div>;
    } else if (detailCurrent.value === null) {
      body = <div>detail error: product #{selectedId} not found</div>;
    } else {
      const d = detailCurrent.value;
      body = (
        <div>
          <h2>{d.title}</h2>
          <div>{money(d.price)}</div>
          <p>{d.description}</p>
        </div>
      );
    }
    detailView = (
      <div>
        {body}
        <button data-testid="retry-detail" onClick={() => setDetailSeq((s) => s + 1)}>
          retry
        </button>
      </div>
    );
  }

  return (
    <div>
      <div>
        <button data-testid="category-all" onClick={() => chooseCategory('all')}>
          all
        </button>
        <button data-testid="category-mugs" onClick={() => chooseCategory('mugs')}>
          mugs
        </button>
        <button data-testid="category-shirts" onClick={() => chooseCategory('shirts')}>
          shirts
        </button>
      </div>
      <div data-testid="list">{listView}</div>
      <div data-testid="count">
        {rows.length} {rows.length === 1 ? 'product' : 'products'}
      </div>
      <div data-testid="detail">{detailView}</div>
    </div>
  );
}
