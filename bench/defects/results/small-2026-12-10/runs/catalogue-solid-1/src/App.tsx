import { createSignal, For } from 'solid-js';
import { fetchProduct, fetchProducts } from './api.js';
import type { Category, Product, ProductDetail } from './api.js';

type ListState =
  | { status: 'loading' }
  | { status: 'ready'; rows: Product[] }
  | { status: 'failed'; message: string };

type DetailState =
  | { status: 'none' }
  | { status: 'loading'; id: number }
  | { status: 'missing'; id: number }
  | { status: 'failed'; id: number; message: string }
  | { status: 'ready'; product: ProductDetail };

const price = (amount: number) => `R${amount.toFixed(2)}`;
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export default function App() {
  const [category, setCategory] = createSignal<Category>('all');
  const [list, setList] = createSignal<ListState>({ status: 'loading' });
  const [selected, setSelected] = createSignal<number | null>(null);
  const [detail, setDetail] = createSignal<DetailState>({ status: 'none' });

  // Plain variables are what the answers are checked against; the signals only show them.
  let currentCategory: Category = 'all';
  let selectedId: number | null = null;
  let listRequest = 0;
  let detailRequest = 0;

  const rows = (): Product[] => {
    const state = list();
    return state.status === 'ready' ? state.rows : [];
  };

  const clearSelection = () => {
    selectedId = null;
    detailRequest++;
    setSelected(null);
    setDetail({ status: 'none' });
  };

  const askList = (cat: Category) => {
    const request = ++listRequest;
    fetchProducts(cat).then(
      (products) => {
        if (request !== listRequest) return;
        setList({ status: 'ready', rows: products });
        if (selectedId !== null && !products.some((p) => p.id === selectedId)) clearSelection();
      },
      (error) => {
        if (request !== listRequest) return;
        setList({ status: 'failed', message: messageOf(error) });
      },
    );
  };

  const askDetail = (id: number) => {
    const request = ++detailRequest;
    setDetail({ status: 'loading', id });
    fetchProduct(id).then(
      (product) => {
        if (request !== detailRequest) return;
        setDetail(product === null ? { status: 'missing', id } : { status: 'ready', product });
      },
      (error) => {
        if (request !== detailRequest) return;
        setDetail({ status: 'failed', id, message: messageOf(error) });
      },
    );
  };

  const pick = (cat: Category) => {
    if (cat === currentCategory) return;
    currentCategory = cat;
    setCategory(cat);
    setList({ status: 'loading' });
    askList(cat);
  };

  const retryList = () => {
    setList({ status: 'loading' });
    askList(currentCategory);
  };

  const choose = (id: number) => {
    if (id === selectedId) return;
    selectedId = id;
    setSelected(id);
    askDetail(id);
  };

  const retryDetail = () => {
    if (selectedId !== null) askDetail(selectedId);
  };

  // The first answer is asked when the page is built; nothing is written until it arrives.
  askList(currentCategory);

  const listView = () => {
    const state = list();
    if (state.status === 'loading') return <p>loading {category()}</p>;
    if (state.status === 'failed') return <p>list error: {state.message}</p>;
    if (state.rows.length === 0) return <p>no products</p>;
    return (
      <ul>
        <For each={state.rows}>
          {(product) => (
            <li>
              <button
                type="button"
                data-testid="product"
                aria-current={selected() === product.id ? 'true' : undefined}
                onClick={() => choose(product.id)}
              >
                {product.title} {price(product.price)}
              </button>
            </li>
          )}
        </For>
      </ul>
    );
  };

  const detailView = () => {
    const state = detail();
    switch (state.status) {
      case 'none':
        return <p>select a product</p>;
      case 'loading':
        return <p>loading #{state.id}</p>;
      case 'missing':
        return <p>detail error: product #{state.id} not found</p>;
      case 'failed':
        return <p>detail error: {state.message}</p>;
      case 'ready':
        return (
          <>
            <h2>{state.product.title}</h2>
            <p>{price(state.product.price)}</p>
            <p>{state.product.description}</p>
          </>
        );
    }
  };

  const countText = () => {
    const n = rows().length;
    return n === 1 ? '1 product' : `${n} products`;
  };

  return (
    <main>
      <nav>
        <button type="button" data-testid="category-all" onClick={() => pick('all')}>
          All
        </button>
        <button type="button" data-testid="category-mugs" onClick={() => pick('mugs')}>
          Mugs
        </button>
        <button type="button" data-testid="category-shirts" onClick={() => pick('shirts')}>
          Shirts
        </button>
      </nav>

      <section>
        <div data-testid="list">{listView()}</div>
        {list().status === 'failed' ? (
          <button type="button" data-testid="retry-list" onClick={retryList}>
            Retry
          </button>
        ) : null}
        <p data-testid="count">{countText()}</p>
      </section>

      <section>
        <div data-testid="detail">{detailView()}</div>
        {selected() === null ? null : (
          <button type="button" data-testid="retry-detail" onClick={retryDetail}>
            Retry
          </button>
        )}
      </section>
    </main>
  );
}
