import { computed, defineComponent, effect, html, repeat, signal, untrack, when } from 'thane';
import { fetchProduct, fetchProducts } from '../api.js';
import type { Category } from '../api.js';

const category = signal<Category>('all');
const selected = signal<number | null>(null);

const list = computed(async () => fetchProducts(category()));
const detail = computed(async () => {
  const id = selected();
  if (id === null) return null;
  const found = await fetchProduct(id);
  if (found === null) throw new Error(`product #${id} not found`);
  return found;
});

const rows = computed(() => (list.loading() || list.error() ? [] : (list() ?? [])));
const count = computed(() => rows().length);
const countText = () => (count() === 1 ? '1 product' : `${count()} products`);

effect(() => {
  if (list.loading() || list.error()) return;
  const current = list();
  if (current === undefined) return;
  const id = untrack(() => selected());
  if (id !== null && !current.some((product) => product.id === id)) selected(null);
});


const price = (value: number) => `R${value.toFixed(2)}`;
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export const App = defineComponent(() => ({
  template: html`
    <div>
      <button data-testid="category-all" @click=${category('all')}>All</button>
      <button data-testid="category-mugs" @click=${category('mugs')}>Mugs</button>
      <button data-testid="category-shirts" @click=${category('shirts')}>Shirts</button>
    </div>
    <div data-testid="list">
      ${when(list.loading(), html`<p>loading ${category()}</p>`)}
      ${when(!list.loading() && list.error(), html`<p>list error: ${message(list.error())}</p><button data-testid="retry-list" @click=${list.reload()}>Retry</button>`)}
      ${when(
        !list.loading() && !list.error(),
        html`<div>${repeat(
          rows(),
          (product) => html`<p data-testid="product" aria-current=${selected() === product.id ? 'true' : 'false'} @click=${selected(product.id)}>${product.title} ${price(product.price)}</p>`,
          { key: 'id', empty: html`<p>no products</p>` },
        )}</div>`,
      )}
    </div>
    <p data-testid="count">${countText()}</p>
    <div data-testid="detail">
      ${when(selected() === null, html`<p>select a product</p>`)}
      ${when(selected() !== null && detail.loading(), html`<p>loading #${selected()}</p>`)}
      ${when(selected() !== null && !detail.loading() && detail.error(), html`<p>detail error: ${message(detail.error())}</p>`)}
      ${when(
        selected() !== null && !detail.loading() && !detail.error() && detail(),
        (product) => html`<div><h2>${product.title}</h2><p>${price(product.price)}</p><p>${product.description}</p></div>`,
      )}
      ${when(selected() !== null, html`<button data-testid="retry-detail" @click=${detail.reload()}>Retry</button>`)}
    </div>
  `,
}));
