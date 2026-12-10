import { createEffect, createMemo, createSignal, For, onSettled, Show } from 'solid-js';
import { fetchProducts, watchStock, type Product } from './api.js';

type Load =
  | { status: 'loading' }
  | { status: 'ok'; items: Product[] }
  | { status: 'error'; message: string };

export default function App() {
  const [load, setLoad] = createSignal<Load>({ status: 'loading' });
  const [selected, setSelected] = createSignal<Product | null>(null);
  const [paused, setPaused] = createSignal(false);
  const [stock, setStock] = createSignal<number | null>(null);
  const [updates, setUpdates] = createSignal(0);

  // Products: each call to load() is the latest question; answers to older questions are ignored.
  let asked = 0;
  function loadProducts() {
    const mine = ++asked;
    setLoad({ status: 'loading' });
    fetchProducts().then(
      (items) => {
        if (mine === asked) setLoad({ status: 'ok', items });
      },
      (err: unknown) => {
        if (mine === asked) {
          setLoad({ status: 'error', message: err instanceof Error ? err.message : String(err) });
        }
      },
    );
  }
  onSettled(() => {
    loadProducts();
  });

  const items = () => {
    const l = load();
    return l.status === 'ok' ? l.items : [];
  };
  const productsStatus = () => {
    const l = load();
    if (l.status === 'loading') return 'loading products';
    if (l.status === 'error') return `products error: ${l.message}`;
    return '';
  };

  // Panel: picking a product resets its figures; the same product picked again changes nothing.
  function pick(product: Product) {
    if (selected()?.id === product.id) return;
    setStock(null);
    setUpdates(0);
    setPaused(false);
    setSelected(product);
  }
  function close() {
    setSelected(null);
    setPaused(false);
  }

  // The one feed: open for the shown product while the panel shows it and it is not paused.
  const watchedId = createMemo(() => {
    const product = selected();
    return product !== null && !paused() ? product.id : null;
  });
  createEffect(
    () => watchedId(),
    (id) => {
      if (id === null) return;
      let live = true;
      const stopFeed = watchStock(id, (figure: number) => {
        if (!live || selected()?.id !== id) return;
        setStock(figure);
        setUpdates((n) => n + 1);
      });
      return () => {
        live = false;
        stopFeed();
      };
    },
  );

  const stockLabel = () => {
    const s = stock();
    if (s === null) return '…';
    if (s === 0) return 'sold out';
    return String(s);
  };
  const updatesLabel = () => `${updates()} ${updates() === 1 ? 'update' : 'updates'}`;
  const lowStock = () => {
    const s = stock();
    return s !== null && s >= 1 && s <= 3;
  };

  return (
    <main>
      <section>
        <h2>Products</h2>
        <div data-testid="products">{productsStatus()}</div>
        <Show when={load().status === 'error'}>
          <button data-testid="retry-products" onClick={() => loadProducts()}>
            retry
          </button>
        </Show>
        <ul>
          <For each={items()}>
            {(product) => (
              <li>
                <button data-testid="product" onClick={() => pick(product)}>
                  {product.title}
                </button>
              </li>
            )}
          </For>
        </ul>
      </section>

      <section data-testid="panel">
        <Show when={selected()} fallback={<p>pick a product</p>}>
          {(product) => (
            <div>
              <p>watching {product().title}</p>
              <p data-testid="stock">stock: {stockLabel()}</p>
              <p data-testid="updates">{updatesLabel()}</p>
              <Show when={lowStock()}>
                <span data-testid="badge">low stock</span>
              </Show>
              <button data-testid="pause" onClick={() => setPaused((p) => !p)}>
                {paused() ? 'resume' : 'pause'}
              </button>
              <button data-testid="close" onClick={() => close()}>
                close
              </button>
            </div>
          )}
        </Show>
      </section>
    </main>
  );
}
