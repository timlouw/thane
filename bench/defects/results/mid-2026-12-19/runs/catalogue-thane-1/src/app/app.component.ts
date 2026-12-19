import { computed, defineComponent, effect, html, repeat, signal, when } from 'thane';
import { fetchProduct, fetchProducts, type Category } from '../api.js';

const category = signal<Category>('all');
const selected = signal<number | null>(null);

const products = computed(async (abort) => {
  const answer = await fetchProducts(category());
  void abort;
  return answer;
});

const detail = computed(async () => {
  const id = selected();
  if (id === null) return null;
  return await fetchProduct(id);
});

const hasSelection = computed(() => selected() !== null);
const rows = computed(() => (products.loading() || products.error() ? [] : (products() ?? [])));
const countText = () => `${rows().length} ${rows().length === 1 ? 'product' : 'products'}`;
const money = (n: number) => `R${n.toFixed(2)}`;

effect(() => {
  if (products.loading() || products.error()) return;
  const list = products();
  if (!list) return;
  const id = untrackedSelected();
  if (id !== null && !list.some((p) => p.id === id)) selected(null);
});

function untrackedSelected(): number | null {
  return selected();
}

export const App = defineComponent(() => html`
  <div>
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
          products,
          (list) => html`${when(
            list().length === 0,
            html`<p>no products</p>`,
            html`<ul>${repeat(
              list(),
              (p) => html`<li data-testid="product" aria-current=${selected() === p.id ? 'true' : null} @click=${selected(p.id)}>${p.title} ${money(p.price)}</li>`,
              { key: 'id' },
            )}</ul>`,
          )}`,
          {
            failed: html`<p>list error: ${products.error()?.message}</p><button data-testid="retry-list" @click=${products.reload()}>Retry</button>`,
          },
        ),
      )}
    </div>
    <p data-testid="count">${countText()}</p>
    <div data-testid="detail">
      ${when(
        hasSelection(),
        html`${when(
          detail.loading(),
          html`<p>loading #${selected()}</p>`,
          when(
            detail,
            (d) => html`${when(d(), (x) => html`<div><h2>${x.title}</h2><p>${money(x.price)}</p><p>${x.description}</p></div>`, html`<p>detail error: product #${selected()} not found</p>`)}`,
            { failed: html`<p>detail error: ${detail.error()?.message}</p>` },
          ),
        )}<button data-testid="retry-detail" @click=${detail.reload()}>Retry</button>`,
        html`<p>select a product</p>`,
      )}
    </div>
  </div>
`);
