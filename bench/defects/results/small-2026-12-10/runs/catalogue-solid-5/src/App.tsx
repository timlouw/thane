import { createSignal, For, onSettled, Show } from 'solid-js';
import { fetchProduct, fetchProducts } from './api.js';
import type { Category, Product, ProductDetail } from './api.js';

type ListState =
  | { status: 'loading' }
  | { status: 'ok'; products: Product[] }
  | { status: 'error'; message: string };

type DetailState =
  | { status: 'idle' }
  | { status: 'loading'; id: number }
  | { status: 'ok'; product: ProductDetail }
  | { status: 'missing'; id: number }
  | { status: 'error'; message: string };

const CATEGORIES: Category[] = ['all', 'mugs', 'shirts'];

const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const money = (price: number): string => `R${price.toFixed(2)}`;

export default function App() {
  const [category, setCategory] = createSignal<Category>('all');
  const [list, setList] = createSignal<ListState>({ status: 'loading' });
  const [selected, setSelected] = createSignal<number | null>(null);
  const [detail, setDetail] = createSignal<DetailState>({ status: 'idle' });

  // Each request takes a run number; an answer is shown only if it is still the latest run.
  let listRun = 0;
  let detailRun = 0;

  const rows = (): Product[] => {
    const l = list();
    return l.status === 'ok' ? l.products : [];
  };
  const countText = () => {
    const n = rows().length;
    return `${n} ${n === 1 ? 'product' : 'products'}`;
  };
  const listError = () => {
    const l = list();
    return l.status === 'error' ? `list error: ${l.message}` : '';
  };
  const okProduct = () => {
    const d = detail();
    return d.status === 'ok' ? d.product : null;
  };
  const detailMessage = () => {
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
      default:
        return '';
    }
  };

  function clearSelection() {
    detailRun++;
    setSelected(null);
    setDetail({ status: 'idle' });
  }

  function loadList(cat: Category) {
    const run = ++listRun;
    setList({ status: 'loading' });
    fetchProducts(cat).then(
      (products) => {
        if (run !== listRun) return;
        setList({ status: 'ok', products });
        const id = selected();
        if (id !== null && !products.some((p) => p.id === id)) clearSelection();
      },
      (e: unknown) => {
        if (run !== listRun) return;
        setList({ status: 'error', message: errorMessage(e) });
      },
    );
  }

  function loadDetail(id: number) {
    const run = ++detailRun;
    setDetail({ status: 'loading', id });
    fetchProduct(id).then(
      (product) => {
        if (run !== detailRun) return;
        setDetail(product === null ? { status: 'missing', id } : { status: 'ok', product });
      },
      (e: unknown) => {
        if (run !== detailRun) return;
        setDetail({ status: 'error', message: errorMessage(e) });
      },
    );
  }

  function changeCategory(cat: Category) {
    if (category() === cat && list().status !== 'error') return;
    setCategory(cat);
    loadList(cat);
  }

  function select(id: number) {
    const failed = detail().status === 'error' || detail().status === 'missing';
    if (selected() === id && !failed) return;
    setSelected(id);
    loadDetail(id);
  }

  function retryDetail() {
    const id = selected();
    if (id !== null) loadDetail(id);
  }

  onSettled(() => {
    loadList('all');
  });

  return (
    <main>
      <nav>
        <For each={CATEGORIES}>
          {(cat) => (
            <button
              type="button"
              data-testid={`category-${cat}`}
              aria-pressed={category() === cat ? 'true' : 'false'}
              onClick={() => changeCategory(cat)}
            >
              {cat}
            </button>
          )}
        </For>
      </nav>

      <section>
        <div data-testid="list">
          <Show when={list().status === 'loading'}>
            <p>{`loading ${category()}`}</p>
          </Show>
          <Show when={list().status === 'ok' && rows().length === 0}>
            <p>no products</p>
          </Show>
          <Show when={rows().length > 0}>
            <ul>
              <For each={rows()}>
                {(p) => (
                  <li>
                    <button
                      type="button"
                      data-testid="product"
                      aria-current={selected() === p.id ? 'true' : undefined}
                      onClick={() => select(p.id)}
                    >
                      {`${p.title} ${money(p.price)}`}
                    </button>
                  </li>
                )}
              </For>
            </ul>
          </Show>
          <Show when={list().status === 'error'}>
            <p>{listError()}</p>
          </Show>
        </div>
        <Show when={list().status === 'error'}>
          <button type="button" data-testid="retry-list" onClick={() => loadList(category())}>
            retry
          </button>
        </Show>
        <p data-testid="count">{countText()}</p>
      </section>

      <section>
        <div data-testid="detail">
          <Show when={okProduct()} fallback={<p>{detailMessage()}</p>}>
            {(p) => (
              <article>
                <h2>{p().title}</h2>
                <p>{money(p().price)}</p>
                <p>{p().description}</p>
              </article>
            )}
          </Show>
        </div>
        <Show when={selected() !== null}>
          <button type="button" data-testid="retry-detail" onClick={retryDetail}>
            retry
          </button>
        </Show>
      </section>
    </main>
  );
}
