import { computed, defineComponent, effect, html, signal, when } from 'thane';
import { fetchProduct, fetchProducts, type Category } from '../api.js';
import { repeat } from 'thane';

const category = signal<Category>('all');
const selected = signal<number | null>(null);

const list = computed(async () => fetchProducts(category()));
const detail = computed(async () => {
  const id = selected();
  return id === null ? null : await fetchProduct(id);
});

const rows = computed(() => (list.loading() || list.error() ? [] : (list() ?? [])));
const count = computed(() => rows().length);

effect(() => {
  if (list.loading() || list.error()) return;
  const current = list();
  if (current === undefined) return;
  const id = untrackedSelected();
  if (id !== null && !current.some((p) => p.id === id)) selected(null);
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
        (e) => html`<p>list error: ${e.message} <button data-testid="retry-list" @click=${list.reload()}>Retry</button></p>`,
        html`<ul>
          ${repeat(
            rows(),
            (p) => html`<li data-testid="product" aria-current=${selected() === p.id ? 'true' : null} @click=${selected(p.id)}>${p.title} R${p.price.toFixed(2)}</li>`,
            { key: 'id', empty: html`<li>no products</li>` },
          )}
        </ul>`,
      ),
    )}
  </div>
  <p data-testid="count">${count()} ${count() === 1 ? 'product' : 'products'}</p>
  <div data-testid="detail">
    ${when(
      selected() === null,
      html`<p>select a product</p>`,
      when(
        detail.loading(),
        html`<p>loading #${selected()}</p>`,
        when(
          detail.error(),
          (e) => html`<p>detail error: ${e.message}</p>`,
          when(
            detail(),
            (d) => html`<div><h2>${d.title}</h2><p>R${d.price.toFixed(2)}</p><p>${d.description}</p></div>`,
            html`<p>detail error: product #${selected()} not found</p>`,
          ),
        ),
      ),
    )}
    ${when(selected() !== null, html`<button data-testid="retry-detail" @click=${detail.reload()}>Retry</button>`)}
  </div>
`);
