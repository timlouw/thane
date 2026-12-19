import { computed, defineComponent, effect, html, onCleanup, repeat, signal, untrack, when } from 'thane';
import { fetchProducts, watchStock } from '../api.js';

type Product = { id: number; title: string };

export const App = defineComponent(() => {
  const products = computed(async () => fetchProducts());
  const selected = signal<Product | null>(null);
  const paused = signal(false);
  const stock = signal<number | null>(null);
  const updates = signal(0);

  const pick = (product: Product) => {
    if (untrack(selected)?.id === product.id) return;
    stock(null);
    updates(0);
    paused(false);
    selected(product);
  };
  const close = () => {
    selected(null);
    paused(false);
    stock(null);
    updates(0);
  };

  effect(() => {
    const product = selected();
    if (!product || paused()) return;
    let open = true;
    const stop = watchStock(product.id, (figure) => {
      if (!open) return;
      stock(figure);
      updates(updates() + 1);
    });
    onCleanup(() => {
      open = false;
      stop();
    });
  });

  const stockText = () => (stock() === null ? 'stock: …' : stock() === 0 ? 'stock: sold out' : `stock: ${stock()}`);
  const low = () => {
    const n = stock();
    return n !== null && n >= 1 && n <= 3;
  };
  const updatesText = () => (updates() === 1 ? '1 update' : `${updates()} updates`);

  return html`
    <div data-testid="products">
      ${when(products, (list) => html`${repeat(list, (p) => html`<div data-testid="product" @click=${pick(p)}>${p.title}</div>`, { key: 'id' })}`, {
        loading: html`<p>loading products</p>`,
        failed: html`<p>products error: ${products.error()?.message}</p><button data-testid="retry-products" @click=${products.reload()}>retry</button>`,
      })}
    </div>
    <div data-testid="panel">
      ${when(selected(), (p) => html`
        <p>watching ${p.title}</p>
        <p data-testid="stock">${stockText()}</p>
        <p data-testid="updates">${updatesText()}</p>
        ${when(low(), html`<span data-testid="badge">low stock</span>`)}
        <button data-testid="pause" @click=${paused(!paused())}>${paused() ? 'resume' : 'pause'}</button>
        <button data-testid="close" @click=${close}>close</button>
      `, html`<p>pick a product</p>`)}
    </div>
  `;
});
