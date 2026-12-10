import { createSignal, For, onSettled, Show } from 'solid-js';
import { fetchProduct, fetchProducts } from './api.js';
import type { Category, Product, ProductDetail } from './api.js';

type ListState =
  | { status: 'loading'; category: Category }
  | { status: 'error'; category: Category; message: string }
  | { status: 'ready'; category: Category; rows: Product[] };

type DetailState =
  | { status: 'none' }
  | { status: 'loading'; id: number }
  | { status: 'error'; id: number; text: string }
  | { status: 'ready'; product: ProductDetail };

const errorMessage = (err: unknown): string => (err instanceof Error ? err.message : String(err));
const price = (value: number): string => `R${value.toFixed(2)}`;

export default function App() {
  const [list, setList] = createSignal<ListState>({ status: 'loading', category: 'all' });
  const [selectedId, setSelectedId] = createSignal<number | null>(null);
  const [detail, setDetail] = createSignal<DetailState>({ status: 'none' });

  // Each request takes a number; only the newest request's answer is applied, so an old answer never shows.
  let listRequest = 0;
  let detailRequest = 0;

  function clearSelection() {
    detailRequest++;
    setSelectedId(null);
    setDetail({ status: 'none' });
  }

  function loadList(category: Category) {
    const request = ++listRequest;
    setList({ status: 'loading', category });
    fetchProducts(category).then(
      (rows) => {
        if (request !== listRequest) return;
        setList({ status: 'ready', category, rows });
        const id = selectedId();
        if (id !== null && !rows.some((p) => p.id === id)) clearSelection();
      },
      (err: unknown) => {
        if (request !== listRequest) return;
        setList({ status: 'error', category, message: errorMessage(err) });
      },
    );
  }

  function loadDetail(id: number) {
    const request = ++detailRequest;
    setDetail({ status: 'loading', id });
    fetchProduct(id).then(
      (product) => {
        if (request !== detailRequest) return;
        if (product === null) {
          setDetail({ status: 'error', id, text: `detail error: product #${id} not found` });
        } else {
          setDetail({ status: 'ready', product });
        }
      },
      (err: unknown) => {
        if (request !== detailRequest) return;
        setDetail({ status: 'error', id, text: `detail error: ${errorMessage(err)}` });
      },
    );
  }

  function select(id: number) {
    setSelectedId(id);
    loadDetail(id);
  }

  onSettled(() => loadList('all'));

  const listContent = () => {
    const state = list();
    if (state.status === 'loading') return `loading ${state.category}`;
    if (state.status === 'error') return `list error: ${state.message}`;
    if (state.rows.length === 0) return 'no products';
    return (
      <ul>
        <For each={state.rows}>
          {(p) => (
            <li>
              <button
                type="button"
                data-testid="product"
                aria-current={selectedId() === p.id ? 'true' : undefined}
                onClick={() => select(p.id)}
              >
                {`${p.title} ${price(p.price)}`}
              </button>
            </li>
          )}
        </For>
      </ul>
    );
  };

  const count = () => {
    const state = list();
    const n = state.status === 'ready' ? state.rows.length : 0;
    return `${n} ${n === 1 ? 'product' : 'products'}`;
  };

  const detailContent = () => {
    const state = detail();
    if (state.status === 'none') return 'select a product';
    if (state.status === 'loading') return `loading #${state.id}`;
    if (state.status === 'error') return state.text;
    return (
      <article>
        <h2>{state.product.title}</h2>
        <p>{price(state.product.price)}</p>
        <p>{state.product.description}</p>
      </article>
    );
  };

  return (
    <main>
      <nav>
        <button
          type="button"
          data-testid="category-all"
          aria-pressed={list().category === 'all' ? 'true' : 'false'}
          onClick={() => loadList('all')}
        >
          All
        </button>
        <button
          type="button"
          data-testid="category-mugs"
          aria-pressed={list().category === 'mugs' ? 'true' : 'false'}
          onClick={() => loadList('mugs')}
        >
          Mugs
        </button>
        <button
          type="button"
          data-testid="category-shirts"
          aria-pressed={list().category === 'shirts' ? 'true' : 'false'}
          onClick={() => loadList('shirts')}
        >
          Shirts
        </button>
      </nav>

      <section>
        <div data-testid="list">{listContent()}</div>
        <Show when={list().status === 'error'}>
          <button type="button" data-testid="retry-list" onClick={() => loadList(list().category)}>
            Retry
          </button>
        </Show>
        <p data-testid="count">{count()}</p>
      </section>

      <section>
        <div data-testid="detail">{detailContent()}</div>
        <Show when={selectedId() !== null}>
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
        </Show>
      </section>
    </main>
  );
}
