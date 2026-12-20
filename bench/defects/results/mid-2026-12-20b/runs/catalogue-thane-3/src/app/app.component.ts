import { computed, defineComponent, effect, html, repeat, signal, when } from 'thane';
import { fetchProduct, fetchProducts } from '../api.js';
import type { Category } from '../api.js';

const category = signal<Category>('all');
const selected = signal<number | null>(null);

const products = computed(async (signal) => {
  const wanted = category();
  const rows = await fetchProducts(wanted);
  if (signal.aborted) throw new Error('aborted');
  return rows;
});

const rows = computed(() => (products.loading() || products.error() ? [] : (products() ?? [])));
const count = computed(() => `${rows().length} ${rows().length === 1 ? 'product' : 'products'}`);

const detail = computed(async (signal) => {
  const id = selected();
  if (id === null) return { product: null };
  const product = await fetchProduct(id);
  if (signal.aborted) throw new Error('aborted');
  return { product };
});

effect(() => {
  if (products.loading() || products.error()) return;
  const list = products();
  if (list === undefined) return;
  const id = untrackedSelected();
  if (id !== null && !list.some((p) => p.id === id)) selected(null);
});

function untrackedSelected(): number | null {
  return selected();
}

const money = (n: number): string => `R${n.toFixed(2)}`;

export const App = defineComponent(() => ({
  template: html`
    <div>
      <button data-testid="category-all" @click=${category('all')}>All</button>
      <button data-testid="category-mugs" @click=${category('mugs')}>Mugs</button>
      <button data-testid="category-shirts" @click=${category('shirts')}>Shirts</button>
    </div>
    <div data-testid="list">
      ${when(
        products.loading(),
        html`<p>loading ${category()}</p>`,
        when(
          products.error(),
          (error) => html`<p>list error: ${error.message}</p><button data-testid="retry-list" @click=${products.reload()}>Retry</button>`,
          when(
            rows().length > 0,
            html`<ul>
              ${repeat(
                rows(),
                (p) => html`<li data-testid="product" aria-current=${selected() === p.id ? 'true' : null} @click=${selected(p.id)}>${p.title} ${money(p.price)}</li>`,
                { key: 'id' },
              )}
            </ul>`,
            html`<p>no products</p>`,
          ),
        ),
      )}
    </div>
    <p data-testid="count">${count()}</p>
    <div data-testid="detail">
      ${when(
        selected() === null,
        html`<p>select a product</p>`,
        when(
          detail.loading(),
          html`<p>loading #${selected()}</p>`,
          when(
            detail.error(),
            (error) => html`<p>detail error: ${error.message}</p>`,
            when(
              detail(),
              (d) =>
                when(
                  d.product,
                  (p) => html`<h2>${p.title}</h2><p>${money(p.price)}</p><p>${p.description}</p>`,
                  html`<p>detail error: product #${selected()} not found</p>`,
                ),
            ),
          ),
        ),
      )}
      ${when(selected() !== null, html`<button data-testid="retry-detail" @click=${detail.reload()}>Retry</button>`)}
    </div>
  `,
}));
