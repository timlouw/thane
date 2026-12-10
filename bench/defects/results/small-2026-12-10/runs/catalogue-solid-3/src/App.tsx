import { createSignal, For, onSettled } from 'solid-js';
import { fetchProducts, fetchProduct } from './api.js';
import type { Category, Product, ProductDetail } from './api.js';

type ListState =
  | { status: 'loading'; category: Category }
  | { status: 'ok'; category: Category; products: Product[] }
  | { status: 'error'; category: Category; message: string };

type DetailState =
  | { status: 'idle' }
  | { status: 'loading'; id: number }
  | { status: 'ok'; id: number; product: ProductDetail }
  | { status: 'missing'; id: number }
  | { status: 'error'; id: number; message: string };

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const priceText = (price: number): string => `R${price.toFixed(2)}`;

export default function App() {
  const [category, setCategory] = createSignal<Category>('all');
  const [list, setList] = createSignal<ListState>({ status: 'loading', category: 'all' });
  const [selectedId, setSelectedId] = createSignal<number | null>(null);
  const [detail, setDetail] = createSignal<DetailState>({ status: 'idle' });

  // Each request takes a token; an answer whose token is no longer the latest is dropped.
  let listToken = 0;
  let detailToken = 0;

  const deselect = () => {
    detailToken++;
    setSelectedId(null);
    setDetail({ status: 'idle' });
  };

  const loadDetail = (id: number) => {
    const token = ++detailToken;
    setDetail({ status: 'loading', id });
    fetchProduct(id).then(
      product => {
        if (token !== detailToken) return;
        setDetail(product === null ? { status: 'missing', id } : { status: 'ok', id, product });
      },
      e => {
        if (token !== detailToken) return;
        setDetail({ status: 'error', id, message: messageOf(e) });
      }
    );
  };

  const select = (id: number) => {
    setSelectedId(id);
    loadDetail(id);
  };

  const loadList = (next: Category) => {
    const token = ++listToken;
    setCategory(next);
    setList({ status: 'loading', category: next });
    fetchProducts(next).then(
      products => {
        if (token !== listToken) return;
        setList({ status: 'ok', category: next, products });
        const id = selectedId();
        if (id !== null && !products.some(p => p.id === id)) deselect();
      },
      e => {
        if (token !== listToken) return;
        setList({ status: 'error', category: next, message: messageOf(e) });
      }
    );
  };

  onSettled(() => loadList('all'));

  const countText = () => {
    const l = list();
    const n = l.status === 'ok' ? l.products.length : 0;
    return `${n} ${n === 1 ? 'product' : 'products'}`;
  };

  const renderList = () => {
    const l = list();
    if (l.status === 'loading') return `loading ${l.category}`;
    if (l.status === 'error') return `list error: ${l.message}`;
    if (l.products.length === 0) return 'no products';
    return (
      <ul>
        <For each={l.products}>
          {p => (
            <li>
              <button
                type="button"
                data-testid="product"
                aria-current={selectedId() === p.id ? 'true' : undefined}
                onClick={() => select(p.id)}
              >
                {`${p.title} ${priceText(p.price)}`}
              </button>
            </li>
          )}
        </For>
      </ul>
    );
  };

  const renderDetail = () => {
    const d = detail();
    switch (d.status) {
      case 'idle':
        return 'select a product';
      case 'loading':
        return `loading #${d.id}`;
      case 'missing':
        return `detail error: product #${d.id} not found`;
      case 'error':
        return `detail error: ${d.message}`;
      case 'ok':
        return (
          <>
            <h2>{d.product.title}</h2>
            <p>{priceText(d.product.price)}</p>
            <p>{d.product.description}</p>
          </>
        );
    }
  };

  return (
    <main>
      <h1>Product catalogue</h1>

      <nav>
        <button
          type="button"
          data-testid="category-all"
          aria-pressed={category() === 'all' ? 'true' : 'false'}
          onClick={() => loadList('all')}
        >
          All
        </button>
        <button
          type="button"
          data-testid="category-mugs"
          aria-pressed={category() === 'mugs' ? 'true' : 'false'}
          onClick={() => loadList('mugs')}
        >
          Mugs
        </button>
        <button
          type="button"
          data-testid="category-shirts"
          aria-pressed={category() === 'shirts' ? 'true' : 'false'}
          onClick={() => loadList('shirts')}
        >
          Shirts
        </button>
      </nav>

      <section>
        <div data-testid="list">{renderList()}</div>
        {list().status === 'error' && (
          <button type="button" data-testid="retry-list" onClick={() => loadList(category())}>
            Retry
          </button>
        )}
        <p data-testid="count">{countText()}</p>
      </section>

      <section>
        <div data-testid="detail">{renderDetail()}</div>
        {selectedId() !== null && (
          <button
            type="button"
            data-testid="retry-detail"
            onClick={() => {
              const id = selectedId();
              if (id !== null) loadDetail(id);
            }}
          >
            Retry
          </button>
        )}
      </section>
    </main>
  );
}
