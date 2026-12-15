import { computed, defineComponent, effect, html, repeat, signal, untrack, when } from 'thane';
import { fetchProduct, fetchProducts } from '../api.js';
import type { Category } from '../api.js';

const category = signal<Category>('all');
const selected = signal<number | null>(null);

const list = computed(async () => ({ rows: await fetchProducts(category()) }));
const detail = computed(async () => {
  const id = selected();
  if (id === null) return { id, product: null };
  return { id, product: await fetchProduct(id) };
});

const rows = computed(() => {
  if (list.loading() || list.error()) return [];
  return list()?.rows ?? [];
});

effect(() => {
  if (list.loading() || list.error()) return;
  const loaded = list();
  if (!loaded) return;
  const id = untrack(() => selected());
  if (id !== null && !loaded.rows.some((row) => row.id === id)) selected(null);
});

const price = (n: number) => `R${n.toFixed(2)}`;
const listText = () => {
  if (list.loading()) return `loading ${category()}`;
  const error = list.error();
  if (error) return `list error: ${(error as Error).message}`;
  return rows().length === 0 ? 'no products' : '';
};
const detailState = () => {
  const id = selected();
  if (id === null) return 'select a product';
  if (detail.loading() || detail()?.id !== id) return `loading #${id}`;
  const error = detail.error();
  if (error) return `detail error: ${(error as Error).message}`;
  return detail()?.product ? '' : `detail error: product #${id} not found`;
};
const found = () => {
  const id = selected();
  const d = detail();
  if (id === null || detail.loading() || detail.error() || !d || d.id !== id) return undefined;
  return d.product ?? undefined;
};
const countText = () => `${rows().length} ${rows().length === 1 ? 'product' : 'products'}`;

export const App = defineComponent(() => ({
  template: html`
    <div>
      <button data-testid="category-all" @click=${category('all')}>All</button>
      <button data-testid="category-mugs" @click=${category('mugs')}>Mugs</button>
      <button data-testid="category-shirts" @click=${category('shirts')}>Shirts</button>
    </div>
    <div data-testid="list">
      <p>${listText()}</p>
      ${when(list.error(), html`<button data-testid="retry-list" @click=${list.reload()}>Retry</button>`)}
      <ul>
        ${repeat(
          rows(),
          (item) => html`<li data-testid="product" aria-current=${item.id === selected() ? 'true' : 'false'} @click=${selected(item.id)}>${item.title} ${price(item.price)}</li>`,
          { key: 'id' },
        )}
      </ul>
    </div>
    <p data-testid="count">${countText()}</p>
    <div data-testid="detail">
      <p>${detailState()}</p>
      ${when(found(), (p) => html`<h2>${p.title}</h2><p>${price(p.price)}</p><p>${p.description}</p>`)}
      ${when(selected() !== null, html`<button data-testid="retry-detail" @click=${detail.reload()}>Retry</button>`)}
    </div>
  `,
}));
