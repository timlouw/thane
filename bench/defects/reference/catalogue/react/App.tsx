// The reference catalogue in React 19: plain hooks, no library. An answer is kept with the question it answers
// (`of`), and shows only while that question is still the current one, so a late answer shows nowhere.
import { useEffect, useState } from 'react';
import { type Category, type Product, type ProductDetail, fetchProduct, fetchProducts } from './api.js';

type Answer<T> = { of: string; value: T } | { of: string; message: string };

const CATEGORIES: Category[] = ['all', 'mugs', 'shirts'];
const price = (amount: number): string => `R${amount.toFixed(2)}`;

export default function App() {
  const [category, setCategory] = useState<Category>('all');
  const [listTry, setListTry] = useState(0);
  const [listAnswer, setListAnswer] = useState<Answer<Product[]> | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [detailTry, setDetailTry] = useState(0);
  const [detailAnswer, setDetailAnswer] = useState<Answer<ProductDetail | null> | null>(null);

  const listOf = `${category}#${listTry}`;
  useEffect(() => {
    let current = true;
    fetchProducts(category).then(
      (value) => {
        if (current) setListAnswer({ of: listOf, value });
      },
      (thrown: Error) => {
        if (current) setListAnswer({ of: listOf, message: thrown.message });
      },
    );
    return () => {
      current = false;
    };
  }, [category, listOf]);

  const detailOf = selected === null ? null : `${selected}#${detailTry}`;
  useEffect(() => {
    if (selected === null || detailOf === null) return;
    let current = true;
    fetchProduct(selected).then(
      (value) => {
        if (current) setDetailAnswer({ of: detailOf, value });
      },
      (thrown: Error) => {
        if (current) setDetailAnswer({ of: detailOf, message: thrown.message });
      },
    );
    return () => {
      current = false;
    };
  }, [selected, detailOf]);

  // null while the current question has no answer yet
  const list = listAnswer?.of === listOf ? listAnswer : null;
  const detail = detailAnswer?.of === detailOf ? detailAnswer : null;
  const rows = list !== null && 'value' in list ? list.value : null;

  // The selection follows the list: a product the shown rows do not have is no longer selected
  if (selected !== null && rows !== null && !rows.some((product) => product.id === selected)) setSelected(null);

  const count = rows?.length ?? 0;

  return (
    <main>
      <nav>
        {CATEGORIES.map((name) => (
          <button key={name} data-testid={`category-${name}`} onClick={() => setCategory(name)}>
            {name}
          </button>
        ))}
      </nav>
      <p data-testid="count">{count === 1 ? '1 product' : `${count} products`}</p>
      <section data-testid="list">
        {list === null ? (
          <p>loading {category}</p>
        ) : 'message' in list ? (
          <p>
            list error: {list.message}{' '}
            <button data-testid="retry-list" onClick={() => setListTry(listTry + 1)}>
              retry
            </button>
          </p>
        ) : list.value.length === 0 ? (
          <p>no products</p>
        ) : (
          <ul>
            {list.value.map((product) => (
              <li
                key={product.id}
                data-testid="product"
                aria-current={product.id === selected ? 'true' : undefined}
                onClick={() => setSelected(product.id)}
              >
                {product.title} {price(product.price)}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section data-testid="detail">
        {selected === null ? (
          <p>select a product</p>
        ) : (
          <>
            {detail === null ? (
              <p>loading #{selected}</p>
            ) : 'message' in detail ? (
              <p>detail error: {detail.message}</p>
            ) : detail.value === null ? (
              <p>detail error: product #{selected} not found</p>
            ) : (
              <>
                <h2>{detail.value.title}</h2>
                <p>{price(detail.value.price)}</p>
                <p>{detail.value.description}</p>
              </>
            )}
            <button data-testid="retry-detail" onClick={() => setDetailTry(detailTry + 1)}>
              retry
            </button>
          </>
        )}
      </section>
    </main>
  );
}
