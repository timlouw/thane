import { computed, defineComponent, effect, html, repeat, signal, untrack, when } from 'thane';
import { fetchProduct, fetchProducts } from '../api.js';
import type { Category } from '../api.js';

const category = signal<Category>('all');
const selected = signal<number | null>(null);

const list = computed(async (_signal) => fetchProducts(category()));
const detail = computed(async (_signal) => {
  const id = selected();
  if (id === null) return { product: null };
  return { product: await fetchProduct(id) };
});

const rowCount = () => (list.loading() || list.error() ? 0 : (list()?.length ?? 0));
const countText = () => `${rowCount()} ${rowCount() === 1 ? 'product' : 'products'}`;
const price = (n: number) => `R${n.toFixed(2)}`;

effect(() => {
  if (list.loading() || list.error()) return;
  const rows = list();
  const id = untrack(selected);
  if (rows && id !== null && !rows.some((row) => row.id === id)) selected(null);
});

export const App = defineComponent(() => html`
  <div>
    <button data-testid="category-all" @click=${category('all')}>All</button>
    <button data-testid="category-mugs" @click=${category('mugs')}>Mugs</button>
    <button data-testid="category-shirts" @click=${category('shirts')}>Shirts</button>
  </div>
  <div data-testid="list">
    ${when(
      list.loading(),
      html`<p>loading ${category()}</p>`,
      when(
        list.error(),
        (error) => html`<p>list error: ${error.message}</p><button data-testid="retry-list" @click=${list.reload()}>Retry</button>`,
        html`${repeat(
          list() ?? [],
          (item) => html`<div data-testid="product" aria-current=${selected() === item.id ? 'true' : null} @click=${selected(item.id)}>${item.title} ${price(item.price)}</div>`,
          { key: 'id', empty: html`<p>no products</p>` },
        )}`,
      ),
    )}
  </div>
  <p data-testid="count">${countText()}</p>
  <div data-testid="detail">
    ${when(
      selected() === null,
      html`<p>select a product</p>`,
      html`${when(
        detail.loading(),
        html`<p>loading #${selected()}</p>`,
        when(
          detail.error(),
          (error) => html`<p>detail error: ${error.message}</p>`,
          html`${when(
            detail()?.product,
            (p) => html`<h2>${p.title}</h2><p>${price(p.price)}</p><p>${p.description}</p>`,
            html`<p>detail error: product #${selected()} not found</p>`,
          )}`,
        ),
      )}<button data-testid="retry-detail" @click=${detail.reload()}>Retry</button>`,
    )}
  </div>
`);
