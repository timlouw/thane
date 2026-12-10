import { createSignal, createMemo, onSettled, For, Show, Switch, Match } from 'solid-js';
import { fetchProduct, fetchProducts } from './api.js';
import type { Category, Product, ProductDetail } from './api.js';

type ListState =
  | { status: 'loading'; category: Category }
  | { status: 'ready'; products: Product[] }
  | { status: 'error'; message: string };

type DetailState =
  | { status: 'none' }
  | { status: 'loading'; id: number }
  | { status: 'ready'; product: ProductDetail }
  | { status: 'error'; message: string };

const CATEGORIES: Category[] = ['all', 'mugs', 'shirts'];
const LABELS: Record<Category, string> = { all: 'All', mugs: 'Mugs', shirts: 'Shirts' };

const price = (value: number): string => `R${value.toFixed(2)}`;
const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export default function App() {
  const [category, setCategory] = createSignal<Category>('all');
  const [list, setList] = createSignal<ListState>({ status: 'loading', category: 'all' });
  const [selected, setSelected] = createSignal<number | null>(null);
  const [detail, setDetail] = createSignal<DetailState>({ status: 'none' });

  // Plain mirrors of the current state, read by handlers and answers: signal reads lag writes until the flush.
  let currentCategory: Category = 'all';
  let currentSelected: number | null = null;
  // Each request takes a ticket; an answer whose ticket is no longer the latest is dropped.
  let listTicket = 0;
  let detailTicket = 0;

  function loadList(cat: Category) {
    const ticket = ++listTicket;
    setList({ status: 'loading', category: cat });
    fetchProducts(cat).then(
      (products) => {
        if (ticket !== listTicket) return;
        setList({ status: 'ready', products });
        if (currentSelected !== null && !products.some((p) => p.id === currentSelected)) select(null);
      },
      (err: unknown) => {
        if (ticket !== listTicket) return;
        setList({ status: 'error', message: messageOf(err) });
      },
    );
  }

  function loadDetail(id: number) {
    const ticket = ++detailTicket;
    setDetail({ status: 'loading', id });
    fetchProduct(id).then(
      (product) => {
        if (ticket !== detailTicket) return;
        setDetail(
          product
            ? { status: 'ready', product }
            : { status: 'error', message: `product #${id} not found` },
        );
      },
      (err: unknown) => {
        if (ticket !== detailTicket) return;
        setDetail({ status: 'error', message: messageOf(err) });
      },
    );
  }

  function chooseCategory(cat: Category) {
    if (cat === currentCategory) return;
    currentCategory = cat;
    setCategory(cat);
    loadList(cat);
  }

  function select(id: number | null) {
    if (id === currentSelected) return;
    currentSelected = id;
    setSelected(id);
    if (id === null) {
      detailTicket++;
      setDetail({ status: 'none' });
    } else {
      loadDetail(id);
    }
  }

  function retryList() {
    loadList(currentCategory);
  }

  function retryDetail() {
    if (currentSelected !== null) loadDetail(currentSelected);
  }

  onSettled(() => {
    loadList(currentCategory);
    return () => {
      // Answers that arrive after the page is gone change nothing.
      listTicket++;
      detailTicket++;
    };
  });

  const rows = createMemo(() => {
    const l = list();
    return l.status === 'ready' ? l.products : [];
  });
  const count = createMemo(() => {
    const n = rows().length;
    return `${n} ${n === 1 ? 'product' : 'products'}`;
  });

  const listLoading = () => {
    const l = list();
    return l.status === 'loading' ? l : undefined;
  };
  const listReady = () => {
    const l = list();
    return l.status === 'ready' ? l : undefined;
  };
  const listError = () => {
    const l = list();
    return l.status === 'error' ? l : undefined;
  };

  const detailLoading = () => {
    const d = detail();
    return d.status === 'loading' ? d : undefined;
  };
  const detailReady = () => {
    const d = detail();
    return d.status === 'ready' ? d : undefined;
  };
  const detailError = () => {
    const d = detail();
    return d.status === 'error' ? d : undefined;
  };

  return (
    <main>
      <h1>Products</h1>
      <nav>
        <For each={CATEGORIES}>
          {(cat) => (
            <button
              type="button"
              data-testid={`category-${cat}`}
              aria-pressed={category() === cat ? 'true' : 'false'}
              onClick={() => chooseCategory(cat)}
            >
              {LABELS[cat]}
            </button>
          )}
        </For>
      </nav>

      <section>
        <p data-testid="count">{count()}</p>
        <div data-testid="list">
          <Switch>
            <Match when={listLoading()}>{(s) => <p>{`loading ${s().category}`}</p>}</Match>
            <Match when={listError()}>{(s) => <p>{`list error: ${s().message}`}</p>}</Match>
            <Match when={listReady()}>
              <Show when={rows().length > 0} fallback={<p>no products</p>}>
                <ul>
                  <For each={rows()}>
                    {(product) => (
                      <li
                        data-testid="product"
                        aria-current={selected() === product.id ? 'true' : undefined}
                        onClick={() => select(product.id)}
                      >
                        {`${product.title} ${price(product.price)}`}
                      </li>
                    )}
                  </For>
                </ul>
              </Show>
            </Match>
          </Switch>
        </div>
        <Show when={listError()}>
          <button type="button" data-testid="retry-list" onClick={retryList}>
            Retry
          </button>
        </Show>
      </section>

      <section>
        <div data-testid="detail">
          <Switch>
            <Match when={detailLoading()}>{(s) => <p>{`loading #${s().id}`}</p>}</Match>
            <Match when={detailError()}>{(s) => <p>{`detail error: ${s().message}`}</p>}</Match>
            <Match when={detailReady()}>
              {(s) => (
                <article>
                  <h2>{s().product.title}</h2>
                  <p>{price(s().product.price)}</p>
                  <p>{s().product.description}</p>
                </article>
              )}
            </Match>
            <Match when={detail().status === 'none'}>
              <p>select a product</p>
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
