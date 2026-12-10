import { createEffect, createMemo, createSignal, For, onSettled, Show } from 'solid-js';
import { fetchProducts, watchStock } from './api.js';
import type { Product } from './api.js';

type Products = { status: 'loading' } | { status: 'ok'; list: Product[] } | { status: 'error'; message: string };

/** The figures of one product's feed: `id` is the product they belong to */
type Feed = { id: number; stock: number | null; updates: number };

export default function App() {
  const [products, setProducts] = createSignal<Products>({ status: 'loading' });
  let attempt = 0;

  const load = () => {
    const mine = ++attempt;
    setProducts({ status: 'loading' });
    fetchProducts().then(
      (list) => {
        if (mine === attempt) setProducts({ status: 'ok', list });
      },
      (err: unknown) => {
        if (mine === attempt) {
          setProducts({ status: 'error', message: err instanceof Error ? err.message : String(err) });
        }
      },
    );
  };
  onSettled(() => load());

  const list = createMemo(() => {
    const s = products();
    return s.status === 'ok' ? s.list : [];
  });
  const productsMessage = createMemo(() => {
    const s = products();
    if (s.status === 'loading') return 'loading products';
    if (s.status === 'error') return `products error: ${s.message}`;
    return null;
  });

  const [picked, setPicked] = createSignal<Product | null>(null);
  const [paused, setPaused] = createSignal(false);
  const [feed, setFeed] = createSignal<Feed>({ id: 0, stock: null, updates: 0 });

  // The product whose feed should be open: none while the panel is closed or paused
  const watched = createMemo(() => {
    const p = picked();
    return p !== null && !paused() ? p.id : null;
  });

  createEffect(
    () => watched(),
    (id) => {
      if (id === null) return;
      let live = true;
      const close = watchStock(id, (stock) => {
        if (!live) return;
        setFeed((f) => (f.id === id ? { id, stock, updates: f.updates + 1 } : f));
      });
      return () => {
        live = false;
        close();
      };
    },
  );

  // The figures to show: only those of the product the panel is on
  const shown = createMemo(() => {
    const p = picked();
    const f = feed();
    return p !== null && p.id === f.id ? f : null;
  });
  const stockText = createMemo(() => {
    const f = shown();
    if (f === null || f.stock === null) return 'stock: …';
    if (f.stock === 0) return 'stock: sold out';
    return `stock: ${f.stock}`;
  });
  const updatesText = createMemo(() => {
    const n = shown()?.updates ?? 0;
    return `${n} update${n === 1 ? '' : 's'}`;
  });
  const low = createMemo(() => {
    const stock = shown()?.stock ?? null;
    return stock !== null && stock >= 1 && stock <= 3;
  });

  const pick = (p: Product) => {
    if (picked()?.id === p.id) return;
    setPaused(false);
    setFeed({ id: p.id, stock: null, updates: 0 });
    setPicked(p);
  };
  const close = () => {
    setPicked(null);
    setPaused(false);
  };
  const togglePause = () => setPaused((v) => !v);

  return (
    <main>
      <div data-testid="products">
        <Show when={productsMessage()}>
          <p>{productsMessage()}</p>
        </Show>
        <Show when={products().status === 'error'}>
          <button data-testid="retry-products" onClick={() => load()}>
            retry
          </button>
        </Show>
        <For each={list()}>
          {(p) => (
            <button data-testid="product" onClick={() => pick(p)}>
              {p.title}
            </button>
          )}
        </For>
      </div>

      <section data-testid="panel">
        <Show when={picked()} fallback={<p>pick a product</p>}>
          {(p) => (
            <>
              <p>watching {p().title}</p>
              <p data-testid="stock">{stockText()}</p>
              <p data-testid="updates">{updatesText()}</p>
              <Show when={low()}>
                <span data-testid="badge">low stock</span>
              </Show>
              <button data-testid="pause" onClick={togglePause}>
                {paused() ? 'resume' : 'pause'}
              </button>
              <button data-testid="close" onClick={close}>
                close
              </button>
            </>
          )}
        </Show>
      </section>
    </main>
  );
}
