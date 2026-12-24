import { createEffect, createSignal, Show } from 'solid-js';
import { watchStock, type Product } from './api.js';

export default function Panel(props: { product: Product; onClose: () => void }) {
  const [paused, setPaused] = createSignal(false);
  const [feed, setFeed] = createSignal<{ stock: number | null; updates: number }>({
    stock: null,
    updates: 0,
  });

  // The feed is open exactly while this panel exists and is not paused.
  createEffect(
    () => (paused() ? null : props.product.id),
    (id) => {
      if (id === null) return;
      return watchStock(id, (stock) => setFeed((last) => ({ stock, updates: last.updates + 1 })));
    },
  );

  const stockText = () => {
    const { stock } = feed();
    if (stock === null) return 'stock: …';
    return stock === 0 ? 'stock: sold out' : `stock: ${stock}`;
  };
  const low = () => {
    const { stock } = feed();
    return stock !== null && stock >= 1 && stock <= 3;
  };

  return (
    <section>
      <h2>{`watching ${props.product.title}`}</h2>
      <p data-testid="stock">{stockText()}</p>
      <p data-testid="updates">{`${feed().updates} ${feed().updates === 1 ? 'update' : 'updates'}`}</p>
      <Show when={low()}>
        <p data-testid="badge">low stock</p>
      </Show>
      <button type="button" data-testid="pause" onClick={() => setPaused((p) => !p)}>
        {paused() ? 'resume' : 'pause'}
      </button>
      <button type="button" data-testid="close" onClick={() => props.onClose()}>
        close
      </button>
    </section>
  );
}
