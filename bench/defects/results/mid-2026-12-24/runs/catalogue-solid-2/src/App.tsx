import { createSignal, For, Match, onSettled, Show, Switch } from 'solid-js';
import { fetchProduct, fetchProducts } from './api.js';
import type { Category, Product, ProductDetail } from './api.js';

type Result<T> =
  | { status: 'loading' }
  | { status: 'ready'; data: T }
  | { status: 'error'; message: string };

const CATEGORIES: Category[] = ['all', 'mugs', 'shirts'];

const price = (value: number) => `R${value.toFixed(2)}`;
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const ready = <T,>(result: Result<T>) => (result.status === 'ready' ? result : undefined);
const failed = <T,>(result: Result<T>) => (result.status === 'error' ? result : undefined);

export default function App() {
  const [category, setCategory] = createSignal<Category>('all');
  const [list, setList] = createSignal<Result<Product[]>>({ status: 'loading' });
  const [selected, setSelected] = createSignal<number | null>(null);
  const [detail, setDetail] = createSignal<Result<ProductDetail>>({ status: 'loading' });

  // Only the answer to the latest request of each kind is used.
  let listRequest = 0;
  let detailRequest = 0;

  const loadList = (next: Category) => {
    const request = ++listRequest;
    setList({ status: 'loading' });
    fetchProducts(next).then(
      (products) => {
        if (request !== listRequest) return;
        setList({ status: 'ready', data: products });
        setSelected((id) => (products.some((p) => p.id === id) ? id : null));
      },
      (error: unknown) => {
        if (request === listRequest) setList({ status: 'error', message: message(error) });
      },
    );
  };

  const loadDetail = (id: number) => {
    const request = ++detailRequest;
    setDetail({ status: 'loading' });
    fetchProduct(id).then(
      (product) => {
        if (request !== detailRequest) return;
        setDetail(
          product
            ? { status: 'ready', data: product }
            : { status: 'error', message: `product #${id} not found` },
        );
      },
      (error: unknown) => {
        if (request === detailRequest) setDetail({ status: 'error', message: message(error) });
      },
    );
  };

  const chooseCategory = (next: Category) => {
    if (next === category()) return;
    setCategory(next);
    loadList(next);
  };

  const select = (id: number) => {
    if (id === selected()) return;
    setSelected(id);
    loadDetail(id);
  };

  const retryDetail = () => {
    const id = selected();
    if (id !== null) loadDetail(id);
  };

  onSettled(() => {
    loadList('all');
  });

  const rows = () => ready(list())?.data ?? [];

  return (
    <main>
      <nav>
        <For each={CATEGORIES}>
          {(name) => (
            <button
              type="button"
              data-testid={`category-${name}`}
              aria-pressed={category() === name ? 'true' : 'false'}
              onClick={() => chooseCategory(name)}
            >
              {name}
            </button>
          )}
        </For>
      </nav>

      <p data-testid="count">
        {rows().length} {rows().length === 1 ? 'product' : 'products'}
      </p>

      <section data-testid="list">
        <Switch>
          <Match when={list().status === 'loading'}>loading {category()}</Match>
          <Match when={failed(list())}>
            {(result) => (
              <>
                <p>list error: {result().message}</p>
                <button type="button" data-testid="retry-list" onClick={() => loadList(category())}>
                  retry
                </button>
              </>
            )}
          </Match>
          <Match when={ready(list())}>
            <ul>
              <For each={rows()} fallback={<li>no products</li>}>
                {(product) => (
                  <li>
                    <button
                      type="button"
                      data-testid="product"
                      aria-current={selected() === product.id ? 'true' : undefined}
                      onClick={() => select(product.id)}
                    >
                      {product.title} {price(product.price)}
                    </button>
                  </li>
                )}
              </For>
            </ul>
          </Match>
        </Switch>
      </section>

      <section data-testid="detail">
        <Show when={selected() !== null} fallback="select a product">
          <>
            <Switch>
              <Match when={detail().status === 'loading'}>loading #{selected()}</Match>
              <Match when={failed(detail())}>
                {(result) => <p>detail error: {result().message}</p>}
              </Match>
              <Match when={ready(detail())}>
                {(result) => (
                  <>
                    <h2>{result().data.title}</h2>
                    <p>{price(result().data.price)}</p>
                    <p>{result().data.description}</p>
                  </>
                )}
              </Match>
            </Switch>
            <button type="button" data-testid="retry-detail" onClick={retryDetail}>
              retry
            </button>
          </>
        </Show>
      </section>
    </main>
  );
}
