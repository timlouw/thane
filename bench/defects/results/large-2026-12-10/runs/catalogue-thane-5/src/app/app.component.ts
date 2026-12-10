import { computed, css, defineComponent, effect, html, repeat, signal, untrack, when } from 'thane';
import { fetchProduct, fetchProducts } from '../api.js';
import type { Category } from '../api.js';

const price = (value: number) => `R${value.toFixed(2)}`;
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export const App = defineComponent(() => {
  const category = signal<Category>('all');
  const selectedId = signal<number | null>(null);

  // The products of the current category; the newest run wins, so only the current category's answer shows
  const products = computed(async () => {
    const asked = category();
    return { category: asked, items: await fetchProducts(asked) };
  });

  // The rows the list shows now: none while loading or failed
  const rows = computed(() => {
    if (products.loading() || products.error() !== undefined) return [];
    const loaded = products();
    return loaded && loaded.category === category() ? loaded.items : [];
  });
  const listReady = computed(
    () => !products.loading() && products.error() === undefined && products()?.category === category(),
  );
  // The error is read first, so the failure is always followed
  const listFailed = computed(() => products.error() !== undefined && !products.loading());
  const count = computed(() => rows().length);

  // The selection follows the list: a product the shown rows do not hold is no longer selected
  effect(() => {
    if (!listReady()) return;
    const shown = rows();
    const id = selectedId();
    if (id !== null && !shown.some((product) => product.id === id)) untrack(() => selectedId(null));
  });

  // The detail of the selected product; the newest run wins
  const detail = computed(async () => {
    const id = selectedId();
    if (id === null) return { id, product: null };
    return { id, product: await fetchProduct(id) };
  });

  const detailLoading = computed(() => selectedId() !== null && detail.loading());
  const detailFailed = computed(() => detail.error() !== undefined && selectedId() !== null && !detail.loading());
  const detailShown = computed(() => {
    const id = selectedId();
    if (id === null || detail.loading() || detail.error() !== undefined) return undefined;
    const loaded = detail();
    return loaded && loaded.id === id ? loaded : undefined;
  });
  const detailProduct = computed(() => detailShown()?.product ?? undefined);
  const detailMissing = computed(() => {
    const shown = detailShown();
    return shown !== undefined && shown.product === null;
  });

  return {
    template: html`
      <main>
        <div class="filter">
          <button data-testid="category-all" class:active=${category() === 'all'} @click=${category('all')}>All</button>
          <button data-testid="category-mugs" class:active=${category() === 'mugs'} @click=${category('mugs')}>
            Mugs
          </button>
          <button data-testid="category-shirts" class:active=${category() === 'shirts'} @click=${category('shirts')}>
            Shirts
          </button>
        </div>
        <p data-testid="count">${count()} ${count() === 1 ? 'product' : 'products'}</p>
        <section data-testid="list">
          ${when(products.loading(), html`<p>loading ${category()}</p>`)}
          ${when(
            listFailed(),
            html`<div>
              <p>list error: ${messageOf(products.error())}</p>
              <button data-testid="retry-list" @click=${products.reload()}>Retry</button>
            </div>`,
          )}
          ${when(listReady() && count() === 0, html`<p>no products</p>`)}
          <ul>
            ${repeat(
              rows(),
              (product) => html`
                <li
                  data-testid="product"
                  aria-current=${selectedId() === product.id ? 'true' : 'false'}
                  @click=${selectedId(product.id)}
                >${product.title} ${price(product.price)}</li>
              `,
              { key: 'id' },
            )}
          </ul>
        </section>
        <section data-testid="detail">
          ${when(selectedId() === null, html`<p>select a product</p>`)}
          ${when(detailLoading(), html`<p>loading #${selectedId()}</p>`)}
          ${when(detailFailed(), html`<p>detail error: ${messageOf(detail.error())}</p>`)}
          ${when(detailMissing(), html`<p>detail error: product #${selectedId()} not found</p>`)}
          ${when(
            detailProduct(),
            (product) => html`<div>
              <h2>${product.title}</h2>
              <p>${price(product.price)}</p>
              <p>${product.description}</p>
            </div>`,
          )}
          ${when(selectedId() !== null, html`<button data-testid="retry-detail" @click=${detail.reload()}>Retry</button>`)}
        </section>
      </main>
    `,
    styles: css`
      li {
        cursor: pointer;
      }
      li[aria-current='true'],
      .active {
        font-weight: bold;
      }
    `,
  };
});
