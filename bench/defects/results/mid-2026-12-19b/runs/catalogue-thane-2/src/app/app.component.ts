import { computed, defineComponent, effect, html, repeat, signal, untrack, when } from 'thane';
import { fetchProduct, fetchProducts, type Category } from '../api.js';

const category = signal<Category>('all');
const selected = signal<number | null>(null);

const list = computed(async () => {
  return await fetchProducts(category());
});

const detail = computed(async () => {
  const id = selected();
  if (id === null) return undefined;
  const product = await fetchProduct(id);
  if (product === null) throw new Error(`product #${id} not found`);
  return product;
});

const rows = () => (list.loading() || list.error() ? [] : (list() ?? []));
const count = () => (rows().length === 1 ? '1 product' : `${rows().length} products`);
const price = (n: number) => `R${n.toFixed(2)}`;

effect(() => {
  if (list.loading() || list.error()) return;
  const items = list();
  if (items === undefined) return;
  const current = untrack(() => selected());
  if (current !== null && !items.some((p) => p.id === current)) selected(null);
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
        (items) => html`${when(items.length === 0, html`<p>no products</p>`)}${repeat(
          items,
          (p) => html`<div data-testid="product" aria-current=${selected() === p.id ? 'true' : null} @click=${selected(p.id)}>${p.title} ${price(p.price)}</div>`,
          { key: 'id' },
        )}`,
        { failed: html`<p>list error: ${list.error()?.message}</p><button data-testid="retry-list" @click=${list.reload()}>Retry</button>` },
      ),
    )}
  </div>
  <p data-testid="count">${count()}</p>
  <div data-testid="detail">
    ${when(
      selected() !== null,
      html`
        <button data-testid="retry-detail" @click=${detail.reload()}>Retry</button>
        ${when(
          detail.loading(),
          html`<p>loading #${selected()}</p>`,
          when(
            detail,
            (d) => html`<h2>${d?.title}</h2><p>${d ? price(d.price) : null}</p><p>${d?.description}</p>`,
            { failed: html`<p>detail error: ${detail.error()?.message}</p>` },
          ),
        )}
      `,
      html`<p>select a product</p>`,
    )}
  </div>
`);
