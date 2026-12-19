import { computed, defineComponent, effect, html, repeat, signal, when } from 'thane';
import { fetchProduct, fetchProducts } from '../api.js';
import type { Category } from '../api.js';

const category = signal<Category>('all');
const selected = signal<number | null>(null);

const list = computed(async () => fetchProducts(category()));
const detail = computed(async () => {
  const id = selected();
  return id === null ? undefined : await fetchProduct(id);
});

const rows = computed(() => (list.loading() || list.error() ? [] : (list() ?? [])));
const count = () => (rows().length === 1 ? '1 product' : `${rows().length} products`);

effect(() => {
  if (list.loading() || list.error()) return;
  const current = list();
  const id = untrackedSelected();
  if (current && id !== null && !current.some((p) => p.id === id)) selected(null);
});
function untrackedSelected(): number | null {
  return selected();
}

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
        html`<p>list error: ${list.error()?.message} <button data-testid="retry-list" @click=${list.reload()}>Retry</button></p>`,
        when(
          rows().length === 0,
          html`<p>no products</p>`,
          html`<ul>${repeat(
            rows(),
            (p) => html`<li data-testid="product" aria-current=${selected() === p.id ? 'true' : null} @click=${selected(p.id)}>${p.title} R${p.price.toFixed(2)}</li>`,
            { key: 'id' },
          )}</ul>`,
        ),
      ),
    )}
  </div>
  <p data-testid="count">${count()}</p>
  <div data-testid="detail">
    ${when(
      selected() === null,
      html`<p>select a product</p>`,
      html`${when(
        detail.loading(),
        html`<p>loading #${selected()}</p>`,
        when(
          detail.error(),
          html`<p>detail error: ${detail.error()?.message}</p>`,
          when(
            detail(),
            (d) => html`<h2>${d.title}</h2><p>R${d.price.toFixed(2)}</p><p>${d.description}</p>`,
            html`<p>detail error: product #${selected()} not found</p>`,
          ),
        ),
      )}<button data-testid="retry-detail" @click=${detail.reload()}>Retry</button>`,
    )}
  </div>
`);
