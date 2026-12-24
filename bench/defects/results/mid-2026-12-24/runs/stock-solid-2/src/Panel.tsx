import { createEffect, createSignal, Show } from 'solid-js';
import { watchStock, type Product } from './api.js';

/** The live stock of one product. It lives as long as the product stays picked. */
export function Panel(props: { product: Product; onClose: () => void }) {
  const [paused, setPaused] = createSignal(false);
  const [feed, setFeed] = createSignal<{ stock: number | null; updates: number }>({
    stock: null,
    updates: 0,
  });

  // The one feed: open while this panel is shown and not paused.
  createEffect(
    () => (paused() ? null : props.product.id),
    (id) => {
      if (id === null) return;
      return watchStock(id, (stock) => setFeed((last) => ({ stock, updates: last.updates + 1 })));
    },
  );

  const stock = () => {
    const figure = feed().stock;
    if (figure === null) return '…';
    return figure === 0 ? 'sold out' : figure;
  };
  const low = () => {
    const figure = feed().stock;
    return figure !== null && figure >= 1 && figure <= 3;
  };

  return (
    <>
      <h2>watching {props.product.title}</h2>
      <p data-testid="stock">stock: {stock()}</p>
      <p data-testid="updates">
        {feed().updates} {feed().updates === 1 ? 'update' : 'updates'}
      </p>
      <Show when={low()}>
        <p data-testid="badge">low stock</p>
      </Show>
      <button data-testid="pause" onClick={() => setPaused((value) => !value)}>
        {paused() ? 'resume' : 'pause'}
      </button>
      <button data-testid="close" onClick={() => props.onClose()}>
        close
      </button>
    </>
  );
}
