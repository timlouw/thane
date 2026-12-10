// The naive catalogue: what a first try gives. It passes the checker and the visible tests, and has the defects
// the hidden tests look for: an answer is shown whenever it arrives, a message stays until something replaces it,
// and what is derived from the list is kept in state of its own.
import { useEffect, useState } from 'react';
import { type Category, type Product, type ProductDetail, fetchProduct, fetchProducts } from './api.js';

const CATEGORIES: Category[] = ['all', 'mugs', 'shirts'];
const price = (amount: number): string => `R${amount.toFixed(2)}`;

export default function App() {
  const [category, setCategory] = useState<Category>('all');
  const [products, setProducts] = useState<Product[]>([]);
  const [count, setCount] = useState(0);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [detail, setDetail] = useState<ProductDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const loadList = (name: Category) => {
    setListLoading(true);
    fetchProducts(name)
      .then((answer) => {
        setProducts(answer);
        setCount(answer.length);
        setListLoading(false);
      })
      .catch((thrown: Error) => {
        setListError(thrown.message);
        setListLoading(false);
      });
  };

  const loadDetail = (id: number) => {
    setDetailLoading(true);
    fetchProduct(id)
      .then((answer) => {
        if (answer === null) setDetailError(`product #${id} not found`);
        else setDetail(answer);
        setDetailLoading(false);
      })
      .catch((thrown: Error) => {
        setDetailError(thrown.message);
        setDetailLoading(false);
      });
  };

  useEffect(() => {
    fetchProducts('all')
      .then((answer) => {
        setProducts(answer);
        setCount(answer.length);
        setListLoading(false);
      })
      .catch((thrown: Error) => {
        setListError(thrown.message);
        setListLoading(false);
      });
  }, []);

  const choose = (name: Category) => {
    setCategory(name);
    loadList(name);
  };

  const select = (id: number) => {
    setSelected(id);
    loadDetail(id);
  };

  return (
    <main>
      <nav>
        {CATEGORIES.map((name) => (
          <button key={name} data-testid={`category-${name}`} onClick={() => choose(name)}>
            {name}
          </button>
        ))}
      </nav>
      <p data-testid="count">{count === 1 ? '1 product' : `${count} products`}</p>
      <section data-testid="list">
        {listLoading ? (
          <p>loading {category}</p>
        ) : listError !== null ? (
          <p>
            list error: {listError}{' '}
            <button data-testid="retry-list" onClick={() => loadList(category)}>
              retry
            </button>
          </p>
        ) : (
          <ul>
            {products.map((product) => (
              <li
                key={product.id}
                data-testid="product"
                aria-current={product.id === selected ? 'true' : undefined}
                onClick={() => select(product.id)}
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
            {detailLoading ? (
              <p>loading #{selected}</p>
            ) : detailError !== null ? (
              <p>detail error: {detailError}</p>
            ) : detail !== null ? (
              <>
                <h2>{detail.title}</h2>
                <p>{price(detail.price)}</p>
                <p>{detail.description}</p>
              </>
            ) : null}
            <button data-testid="retry-detail" onClick={() => loadDetail(selected)}>
              retry
            </button>
          </>
        )}
      </section>
    </main>
  );
}
