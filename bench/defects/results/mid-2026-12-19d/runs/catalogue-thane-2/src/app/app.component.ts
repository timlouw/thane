import { computed, defineComponent, effect, html, repeat, signal, untrack, when } from 'thane';
import { fetchProduct, fetchProducts, type Category } from '../api.js';

const category = signal<Category>('all');
const selectedId = signal<number | null>(null);

const list = computed(async () => fetchProducts(category()));
const detail = computed(async () => {
  const id = selectedId();
  if (id === null) return undefined;
  return fetchProduct(id);
});

const rows = computed(() => (list.loading() || list.error() ? [] : (list() ?? [])));
const count = computed(() => rows().length);

effect(() => {
  if (list.loading() || list.error()) return;
  const loaded = list();
  if (!loaded) return;
  const id = untrack(() => selectedId());
  if (id !== null && !loaded.some((p) => p.id === id)) selectedId(null);
});

const price = (n: number) => `R${n.toFixed(2)}`;

export const App = defineComponent(() => {
  return html`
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
          (error) => html`<p>list error: ${error.message} <button data-testid="retry-list" @click=${list.reload()}>Retry</button></p>`,
          when(
            rows().length === 0,
            html`<p>no products</p>`,
            html`<ul>
              ${repeat(
                rows(),
                (p) => html`<li
                  data-testid="product"
                  aria-current=${p.id === selectedId() ? 'true' : null}
                  @click=${selectedId(p.id)}
                >
                  ${p.title} ${price(p.price)}
                </li>`,
                { key: 'id' },
              )}
            </ul>`,
          ),
        ),
      )}
    </div>
    <p data-testid="count">${count()} ${count() === 1 ? 'product' : 'products'}</p>
    <div data-testid="detail">
      ${when(
        selectedId() === null,
        html`<p>select a product</p>`,
        when(
          detail.loading(),
          html`<p>loading #${selectedId()}</p>`,
          when(
            detail.error(),
            (error) => html`<p>detail error: ${error.message}</p>`,
            when(
              detail(),
              (d) => html`<div><h2>${d.title}</h2><p>${price(d.price)}</p><p>${d.description}</p></div>`,
              html`<p>detail error: product #${selectedId()} not found</p>`,
            ),
          ),
        ),
      )}
      ${when(selectedId() !== null, html`<button data-testid="retry-detail" @click=${detail.reload()}>Retry</button>`)}
    </div>
  `;
});
