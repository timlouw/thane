import { createSignal, createMemo, For, Show, Switch, Match } from 'solid-js';
import { fetchProducts, fetchProduct } from './api.js';
import type { Category, Product, ProductDetail } from './api.js';

type ListState =
  | { kind: 'loading' }
  | { kind: 'ok'; items: Product[] }
  | { kind: 'error'; message: string };

type DetailState =
  | { kind: 'none' }
  | { kind: 'loading'; id: number }
  | { kind: 'ok'; product: ProductDetail }
  | { kind: 'notfound'; id: number }
  | { kind: 'error'; message: string };

const CATEGORIES: Category[] = ['all', 'mugs', 'shirts'];

const price = (n: number) => `R${n.toFixed(2)}`;
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function App() {
  const [category, setCategory] = createSignal<Category>('all');
  const [list, setList] = createSignal<ListState>({ kind: 'loading' });
  const [selected, setSelected] = createSignal<number | null>(null);
  const [detail, setDetail] = createSignal<DetailState>({ kind: 'none' });

  // Plain mirrors of the current request and selection, so that late answers can be told apart
  // from the current one without waiting for a reactive flush.
  let listToken = 0;
  let currentCategory: Category = 'all';
  let detailToken = 0;
  let currentSelected: number | null = null;

  const loadList = (cat: Category) => {
    currentCategory = cat;
    setCategory(cat);
    setList({ kind: 'loading' });
    requestList(cat);
  };

  // Asks for a category's products; only the answer to the latest request is kept.
  const requestList = (cat: Category) => {
    const token = ++listToken;
    fetchProducts(cat).then(
      (items) => {
        if (token !== listToken) return;
        setList({ kind: 'ok', items });
        if (currentSelected !== null && !items.some((p) => p.id === currentSelected)) {
          clearSelection();
        }
      },
      (e: unknown) => {
        if (token !== listToken) return;
        setList({ kind: 'error', message: messageOf(e) });
      },
    );
  };

  const loadDetail = (id: number) => {
    const token = ++detailToken;
    currentSelected = id;
    setSelected(id);
    setDetail({ kind: 'loading', id });
    fetchProduct(id).then(
      (product) => {
        if (token !== detailToken) return;
        setDetail(product ? { kind: 'ok', product } : { kind: 'notfound', id });
      },
      (e: unknown) => {
        if (token !== detailToken) return;
        setDetail({ kind: 'error', message: messageOf(e) });
      },
    );
  };

  const clearSelection = () => {
    detailToken++;
    currentSelected = null;
    setSelected(null);
    setDetail({ kind: 'none' });
  };

  const chooseCategory = (cat: Category) => {
    if (cat === currentCategory) return;
    loadList(cat);
  };

  const select = (id: number) => {
    if (id === currentSelected) return;
    loadDetail(id);
  };

  const retryDetail = () => {
    if (currentSelected !== null) loadDetail(currentSelected);
  };

  // The page starts loading 'all' (the initial state already says so).
  requestList('all');

  const rows = createMemo(() => {
    const l = list();
    return l.kind === 'ok' ? l.items : [];
  });
  const listError = createMemo(() => {
    const l = list();
    return l.kind === 'error' ? l.message : null;
  });
  const count = () => {
    const n = rows().length;
    return `${n} ${n === 1 ? 'product' : 'products'}`;
  };

  const shownProduct = createMemo(() => {
    const d = detail();
    return d.kind === 'ok' ? d.product : null;
  });
  const detailError = createMemo(() => {
    const d = detail();
    if (d.kind === 'notfound') return `product #${d.id} not found`;
    if (d.kind === 'error') return d.message;
    return null;
  });
  const loadingId = createMemo(() => {
    const d = detail();
    return d.kind === 'loading' ? d.id : null;
  });

  return (
    <main>
      <h1>Product catalogue</h1>
      <nav>
        <For each={CATEGORIES}>
          {(cat) => (
            <button
              type="button"
              data-testid={`category-${cat}`}
              aria-pressed={category() === cat ? 'true' : 'false'}
              onClick={() => chooseCategory(cat)}
            >
              {cat}
            </button>
          )}
        </For>
      </nav>

      <section>
        <p data-testid="count">{count()}</p>
        <div data-testid="list">
          <Switch>
            <Match when={list().kind === 'loading'}>
              <p>loading {category()}</p>
            </Match>
            <Match when={listError() !== null}>
              <p>list error: {listError()}</p>
            </Match>
            <Match when={rows().length === 0}>
              <p>no products</p>
            </Match>
            <Match when={rows().length > 0}>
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
                        {p.title} {price(p.price)}
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            </Match>
          </Switch>
        </div>
        <Show when={listError() !== null}>
          <button type="button" data-testid="retry-list" onClick={() => loadList(currentCategory)}>
            Retry
          </button>
        </Show>
      </section>

      <section>
        <div data-testid="detail">
          <Switch>
            <Match when={detail().kind === 'none'}>
              <p>select a product</p>
            </Match>
            <Match when={loadingId() !== null}>
              <p>loading #{loadingId()}</p>
            </Match>
            <Match when={detailError() !== null}>
              <p>detail error: {detailError()}</p>
            </Match>
            <Match when={shownProduct()}>
              {(p) => (
                <article>
                  <h2>{p().title}</h2>
                  <p>{price(p().price)}</p>
                  <p>{p().description}</p>
                </article>
              )}
            </Match>
          </Switch>
        </div>
        <Show when={selected() !== null}>
          <button type="button" data-testid="retry-detail" onClick={retryDetail}>
            Retry
          </button>
        </Show>
      </section>
    </main>
  );
}
