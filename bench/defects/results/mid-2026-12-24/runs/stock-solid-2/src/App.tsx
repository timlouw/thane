import { createSignal, For, Match, onSettled, Show, Switch } from 'solid-js';
import { fetchProducts, watchStock, type Product } from './api.js';
import { Panel } from './Panel';

type Products =
  | { status: 'loading' }
  | { status: 'failed'; message: string }
  | { status: 'ready'; items: Product[] };

export default function App() {
  const [products, setProducts] = createSignal<Products>({ status: 'loading' });
  const [picked, setPicked] = createSignal<Product | null>(null);

  const ask = () => {
    fetchProducts().then(
      (items) => setProducts({ status: 'ready', items }),
      (error: Error) => setProducts({ status: 'failed', message: error.message }),
    );
  };
  onSettled(ask);

  const retry = () => {
    setProducts({ status: 'loading' });
    ask();
  };

  const failure = () => {
    const state = products();
    return state.status === 'failed' ? state : undefined;
  };
  const items = () => {
    const state = products();
    return state.status === 'ready' ? state.items : [];
  };

  return (
    <main>
      <section data-testid="products">
        <Switch>
          <Match when={products().status === 'loading'}>
            <p>loading products</p>
          </Match>
          <Match when={failure()}>
            {(failed) => (
              <>
                <p>products error: {failed().message}</p>
                <button data-testid="retry-products" onClick={retry}>
                  retry
                </button>
              </>
            )}
          </Match>
          <Match when={products().status === 'ready'}>
            <ul>
              <For each={items()}>
                {(product) => (
                  <li>
                    <button data-testid="product" onClick={() => setPicked(product)}>
                      {product.title}
                    </button>
                  </li>
                )}
              </For>
            </ul>
          </Match>
        </Switch>
      </section>
      <section data-testid="panel">
        <Show when={picked()} keyed fallback={<p>pick a product</p>}>
          {(product) => <Panel product={product} onClose={() => setPicked(null)} />}
        </Show>
      </section>
    </main>
  );
}
