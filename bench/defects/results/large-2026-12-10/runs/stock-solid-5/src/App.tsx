import { createMemo, createSignal, For, Match, onSettled, Show, Switch } from 'solid-js';
import { fetchProducts, watchStock } from './api.js';
import type { Product } from './api.js';

type ProductsState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; products: Product[] };

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export default function App() {
  // ---- products ----
  const [products, setProducts] = createSignal<ProductsState>({ kind: 'loading' });
  let productsRequest = 0;

  const askProducts = () => {
    const ticket = ++productsRequest;
    fetchProducts().then(
      list => {
        if (ticket === productsRequest) setProducts({ kind: 'ready', products: list });
      },
      (err: unknown) => {
        if (ticket === productsRequest) setProducts({ kind: 'error', message: messageOf(err) });
      },
    );
  };

  const productsError = createMemo(() => {
    const s = products();
    return s.kind === 'error' ? s.message : undefined;
  });
  const productList = createMemo(() => {
    const s = products();
    return s.kind === 'ready' ? s.products : undefined;
  });

  const retryProducts = () => {
    setProducts({ kind: 'loading' });
    askProducts();
  };

  // ---- panel ----
  const [picked, setPicked] = createSignal<Product | null>(null);
  const [stock, setStock] = createSignal<number | null>(null);
  const [updates, setUpdates] = createSignal(0);
  const [paused, setPaused] = createSignal(false);

  // The one open feed, if any. Plain variables: they are the source of truth for
  // which feed may write to the panel, and they change synchronously.
  let pickedId: number | null = null;
  let session = 0;
  let count = 0;
  let closeFeed: (() => void) | null = null;

  const stopFeed = () => {
    session++;
    const close = closeFeed;
    closeFeed = null;
    close?.();
  };

  const startFeed = (id: number) => {
    stopFeed();
    const mine = session;
    closeFeed = watchStock(id, figure => {
      if (mine !== session || pickedId !== id) return;
      count++;
      setStock(figure);
      setUpdates(count);
    });
  };

  const pick = (product: Product) => {
    if (pickedId === product.id) return;
    stopFeed();
    pickedId = product.id;
    count = 0;
    setPicked(product);
    setStock(null);
    setUpdates(0);
    setPaused(false);
    startFeed(product.id);
  };

  const close = () => {
    stopFeed();
    pickedId = null;
    count = 0;
    setPicked(null);
    setStock(null);
    setUpdates(0);
    setPaused(false);
  };

  const togglePause = () => {
    if (pickedId === null) return;
    if (closeFeed) {
      stopFeed();
      setPaused(true);
    } else {
      setPaused(false);
      startFeed(pickedId);
    }
  };

  askProducts();
  onSettled(() => () => {
    productsRequest++;
    stopFeed();
  });

  const stockText = () => {
    const n = stock();
    if (n === null) return 'stock: …';
    if (n === 0) return 'stock: sold out';
    return `stock: ${n}`;
  };
  const updatesText = () => `${updates()} ${updates() === 1 ? 'update' : 'updates'}`;
  const lowStock = () => {
    const n = stock();
    return n !== null && n >= 1 && n <= 3;
  };

  return (
    <main>
      <section data-testid="products">
        <Switch>
          <Match when={products().kind === 'loading'}>
            <p>loading products</p>
          </Match>
          <Match when={productsError()}>
            {message => (
              <div>
                <p>products error: {message()}</p>
                <button type="button" data-testid="retry-products" onClick={retryProducts}>
                  retry
                </button>
              </div>
            )}
          </Match>
          <Match when={productList()}>
            {list => (
              <ul>
                <For each={list()}>
                  {product => (
                    <li>
                      <button type="button" data-testid="product" onClick={() => pick(product)}>
                        {product.title}
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            )}
          </Match>
        </Switch>
      </section>

      <section data-testid="panel">
        <Show when={picked()} fallback={<p>pick a product</p>}>
          {product => (
            <div>
              <h2>watching {product().title}</h2>
              <p data-testid="stock">{stockText()}</p>
              <p data-testid="updates">{updatesText()}</p>
              <Show when={lowStock()}>
                <span data-testid="badge">low stock</span>
              </Show>
              <button type="button" data-testid="pause" onClick={togglePause}>
                {paused() ? 'resume' : 'pause'}
              </button>
              <button type="button" data-testid="close" onClick={close}>
                close
              </button>
            </div>
          )}
        </Show>
      </section>
    </main>
  );
}
