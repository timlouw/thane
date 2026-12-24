import { createSignal, For, Match, onSettled, Show, Switch } from 'solid-js';
import { fetchProducts, type Product } from './api.js';
import Panel from './Panel';

type Products =
  | { status: 'loading' }
  | { status: 'ready'; list: Product[] }
  | { status: 'error'; message: string };

export default function App() {
  const [products, setProducts] = createSignal<Products>({ status: 'loading' });
  const [picked, setPicked] = createSignal<Product | null>(null);

  const load = () => {
    fetchProducts().then(
      (list) => setProducts({ status: 'ready', list }),
      (error: Error) => setProducts({ status: 'error', message: error.message }),
    );
  };
  const retry = () => {
    setProducts({ status: 'loading' });
    load();
  };
  onSettled(load);

  const list = () => {
    const state = products();
    return state.status === 'ready' ? state.list : [];
  };
  const errorMessage = () => {
    const state = products();
    return state.status === 'error' ? state.message : null;
  };

  return (
    <main>
      <div data-testid="products">
        <Switch>
          <Match when={products().status === 'loading'}>loading products</Match>
          <Match when={errorMessage() !== null}>
            <p>{`products error: ${errorMessage()}`}</p>
            <button type="button" data-testid="retry-products" onClick={retry}>
              retry
            </button>
          </Match>
          <Match when={products().status === 'ready'}>
            <ul>
              <For each={list()}>
                {(product) => (
                  <li>
                    <button type="button" data-testid="product" onClick={() => setPicked(product)}>
                      {product.title}
                    </button>
                  </li>
                )}
              </For>
            </ul>
          </Match>
        </Switch>
      </div>
      <div data-testid="panel">
        {/* keyed: each product picked gets a fresh panel, with its own figures and feed */}
        <Show when={picked()} keyed fallback={<p>pick a product</p>}>
          {(product) => <Panel product={product} onClose={() => setPicked(null)} />}
        </Show>
      </div>
    </main>
  );
}
