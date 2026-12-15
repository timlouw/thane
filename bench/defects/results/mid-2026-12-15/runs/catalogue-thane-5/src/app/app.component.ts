import { computed, defineComponent, effect, html, repeat, signal, when } from 'thane';
import { fetchProduct, fetchProducts, type Category } from '../api.js';

const category = signal<Category>('all');
const selectedId = signal<number | null>(null);

const products = computed(async () => {
  const current = category();
  return await fetchProducts(current);
});

const detail = computed(async () => {
  const id = selectedId();
  if (id === null) return undefined;
  return await fetchProduct(id);
});

const rows = computed(() => (products.loading() || products.error() ? [] : (products() ?? [])));
const listLoading = computed(() => products.loading());
const listFailed = computed(() => !products.loading() && !!products.error());
const listEmpty = computed(() => !products.loading() && !products.error() && rows().length === 0);
const listMessage = computed(() => (products.error() as Error | undefined)?.message ?? '');
const countText = computed(() => (rows().length === 1 ? '1 product' : `${rows().length} products`));

const detailLoading = computed(() => selectedId() !== null && detail.loading());
const detailFailed = computed(() => selectedId() !== null && !detail.loading() && !!detail.error());
const detailMessage = computed(() => (detail.error() as Error | undefined)?.message ?? '');
const detailValue = computed(() => (selectedId() === null || detail.loading() || detail.error() ? undefined : detail()));
const detailMissing = computed(
  () => selectedId() !== null && !detail.loading() && !detail.error() && detail() === null,
);
const detailShown = computed(() => {
  const value = detailValue();
  return value ? value : undefined;
});
const price = (value: number) => `R${value.toFixed(2)}`;

// the selection follows the list
effect(() => {
  if (products.loading() || products.error()) return;
  const list = products();
  if (!list) return;
  const id = selectedId();
  if (id !== null && !list.some((p) => p.id === id)) selectedId(null);
});

export const App = defineComponent(() => ({
  template: html`
    <div>
      <button data-testid="category-all" @click=${category('all')}>All</button>
      <button data-testid="category-mugs" @click=${category('mugs')}>Mugs</button>
      <button data-testid="category-shirts" @click=${category('shirts')}>Shirts</button>
    </div>
    <div data-testid="list">
      ${when(listLoading(), html`<p>loading ${category()}</p>`)}
      ${when(listEmpty(), html`<p>no products</p>`)}
      ${when(
        listFailed(),
        html`<p>list error: ${listMessage()}</p>
          <button data-testid="retry-list" @click=${products.reload()}>Retry</button>`,
      )}
      <ul>
        ${repeat(
          rows(),
          (p) => html`<li data-testid="product" aria-current=${p.id === selectedId() ? 'true' : 'false'} @click=${selectedId(p.id)}>${p.title} ${price(p.price)}</li>`,
          { key: 'id' },
        )}
      </ul>
    </div>
    <p data-testid="count">${countText()}</p>
    <div data-testid="detail">
      ${when(selectedId() === null, html`<p>select a product</p>`)}
      ${when(detailLoading(), html`<p>loading #${selectedId()}</p>`)}
      ${when(detailMissing(), html`<p>detail error: product #${selectedId()} not found</p>`)}
      ${when(detailFailed(), html`<p>detail error: ${detailMessage()}</p>`)}
      ${when(
        detailShown(),
        (d) => html`<h2>${d.title}</h2>
          <p>${price(d.price)}</p>
          <p>${d.description}</p>`,
      )}
      ${when(selectedId() !== null, html`<button data-testid="retry-detail" @click=${detail.reload()}>Retry</button>`)}
    </div>
  `,
}));
