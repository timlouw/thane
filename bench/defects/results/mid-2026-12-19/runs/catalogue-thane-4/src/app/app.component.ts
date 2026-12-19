import { computed, defineComponent, effect, html, repeat, signal, untrack, when } from 'thane';
import { fetchProduct, fetchProducts } from '../api.js';
import type { Category } from '../api.js';

const category = signal<Category>('all');
const selected = signal<number | null>(null);

const list = computed(async () => fetchProducts(category()));
const detail = computed(async () => {
  const id = selected();
  if (id === null) return { product: null };
  return { product: await fetchProduct(id) };
});

const rows = () => (list.loading() || list.error() ? [] : (list() ?? []));
const count = () => `${rows().length} ${rows().length === 1 ? 'product' : 'products'}`;
const price = (n: number) => `R${n.toFixed(2)}`;

effect(() => {
  if (list.loading() || list.error()) return;
  const items = list();
  const id = untrack(selected);
  if (items && id !== null && !items.some((p) => p.id === id)) selected(null);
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
        list,
        (items) => html`<ul>${repeat(
          items(),
          (p) => html`<li data-testid="product" aria-current=${selected() === p.id ? 'true' : null} @click=${selected(p.id)}>${p.title} ${price(p.price)}</li>`,
          { key: 'id', empty: html`<li>no products</li>` },
        )}</ul>`,
        {
          failed: html`<p>list error: ${list.error()?.message}</p><button data-testid="retry-list" @click=${list.reload()}>Retry</button>`,
        },
      ),
    )}
  </div>
  <p data-testid="count">${count()}</p>
  <div data-testid="detail">
    ${when(
      selected(),
      (id) => html`${when(
        detail.loading(),
        html`<p>loading #${id}</p>`,
        when(
          detail,
          (d) => html`${when(
            d().product,
            (p) => html`<h2>${p.title}</h2><p>${price(p.price)}</p><p>${p.description}</p>`,
            html`<p>detail error: product #${id} not found</p>`,
          )}`,
          { failed: html`<p>detail error: ${detail.error()?.message}</p>` },
        ),
      )}<button data-testid="retry-detail" @click=${detail.reload()}>Retry</button>`,
      html`<p>select a product</p>`,
    )}
  </div>
`);
