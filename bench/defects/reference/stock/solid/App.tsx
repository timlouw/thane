// The reference stock watcher in Solid 2.0. The panel is a component, made anew for each product that is picked, so
// nothing of the product before is kept. Its feed is an effect: the cleanup the effect returns closes the feed, so a
// feed is open exactly while the panel shows its product and is not paused.
import { createEffect, createMemo, createSignal, Errored, For, isPending, Loading, Show } from 'solid-js';
import { type Product, fetchProducts, watchStock } from './api.js';

const message = (thrown: unknown): string => (thrown instanceof Error ? thrown.message : String(thrown));

function Panel(props: { product: Product; onClose: () => void }) {
  const [paused, setPaused] = createSignal(false);
  const [stock, setStock] = createSignal<number>();
  const [updates, setUpdates] = createSignal(0);

  createEffect(paused, (isPaused) => {
    if (isPaused) return;
    return watchStock(props.product.id, (figure) => {
      setStock(figure);
      setUpdates((count) => count + 1);
    });
  });

  return (
    <>
      <h2>watching {props.product.title}</h2>
      <p data-testid="stock">stock: {stock() === undefined ? '…' : stock() === 0 ? 'sold out' : stock()}</p>
      <p data-testid="updates">{updates() === 1 ? '1 update' : `${updates()} updates`}</p>
      <Show when={[1, 2, 3].includes(stock() ?? 0)}>
        <p data-testid="badge">low stock</p>
      </Show>
      <button data-testid="pause" onClick={() => setPaused((now) => !now)}>
        {paused() ? 'resume' : 'pause'}
      </button>
      <button data-testid="close" onClick={() => props.onClose()}>
        close
      </button>
    </>
  );
}

export default function App() {
  const products = createMemo(() => fetchProducts());
  const [picked, setPicked] = createSignal<Product>();

  return (
    <main>
      <section data-testid="products">
        {/* `on`: after a retry <Errored> keeps the error up until the answer. This shows the fallback meanwhile */}
        <Loading on={isPending(() => products())} fallback={<p>loading products</p>}>
          <Errored
            fallback={(error, reset) => (
              <p>
                products error: {message(error())}{' '}
                <button data-testid="retry-products" onClick={reset}>
                  retry
                </button>
              </p>
            )}
          >
            <ul>
              <For each={products()}>
                {(product) => (
                  <li data-testid="product" onClick={() => setPicked(product)}>
                    {product.title}
                  </li>
                )}
              </For>
            </ul>
          </Errored>
        </Loading>
      </section>
      <section data-testid="panel">
        {/* `keyed`: each product that is picked gets a panel of its own. Picking the one that shows is no change */}
        <Show when={picked()} keyed fallback={<p>pick a product</p>}>
          {(product) => <Panel product={product} onClose={() => setPicked(undefined)} />}
        </Show>
      </section>
    </main>
  );
}
