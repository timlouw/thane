import { computed, defineComponent, effect, html, repeat, signal, untrack, when } from 'thane';
import { fetchProduct, fetchProducts } from '../api.js';
import type { Category } from '../api.js';

const money = (n: number) => `R${n.toFixed(2)}`;

export const App = defineComponent(() => {
  const category = signal<Category>('all');
  const selected = signal<number | null>(null);

  const list = computed(async () => fetchProducts(category()));
  const detail = computed(async () => {
    const id = selected();
    if (id === null) return undefined;
    return (await fetchProduct(id)) ?? null;
  });

  const listBusy = () => list.loading();
  const listFailed = () => !list.loading() && list.error();
  const rows = computed(() => (list.loading() || list.error() ? [] : (list() ?? [])));
  const listError = () => String((list.error() as Error | undefined)?.message ?? '');
  const detailBusy = () => detail.loading();
  const detailFailed = () => !detail.loading() && detail.error();
  const detailError = () => String((detail.error() as Error | undefined)?.message ?? '');
  const detailOk = () => (detail.loading() || detail.error() ? undefined : detail());
  const noneSelected = () => selected() === null;
  const notFound = () => detailOk() === null;
  const countText = () => (rows().length === 1 ? '1 product' : `${rows().length} products`);
  const showNoProducts = () => !listBusy() && !listFailed() && rows().length === 0;
  const showDetailLoading = () => !noneSelected() && detailBusy();
  const showDetailFailed = () => !noneSelected() && detailFailed();
  const showNotFound = () => !noneSelected() && !detailBusy() && !detailFailed() && notFound();

  effect(() => {
    if (list.loading() || list.error()) return;
    const l = list();
    const s = untrack(() => selected());
    if (l && s !== null && !l.some((p) => p.id === s)) selected(null);
  });

  return html`
    <div>
      <button data-testid="category-all" @click=${category('all')}>All</button>
      <button data-testid="category-mugs" @click=${category('mugs')}>Mugs</button>
      <button data-testid="category-shirts" @click=${category('shirts')}>Shirts</button>
    </div>
    <div data-testid="list">
      ${when(listBusy(), html`<p>loading ${category()}</p>`)}
      ${when(listFailed(), html`<p>list error: ${listError()}</p>`)}
      ${when(listFailed(), html`<button data-testid="retry-list" @click=${list.reload()}>Retry</button>`)}
      ${when(showNoProducts(), html`<p>no products</p>`)}
      ${repeat(
        rows(),
        (p) => html`<div data-testid="product" aria-current=${String(selected() === p.id)} @click=${selected(p.id)}>${p.title} ${money(p.price)}</div>`,
        { key: 'id' },
      )}
    </div>
    <p data-testid="count">${countText()}</p>
    <div data-testid="detail">
      ${when(noneSelected(), html`<p>select a product</p>`)}
      ${when(showDetailLoading(), html`<p>loading #${selected()}</p>`)}
      ${when(showDetailFailed(), html`<p>detail error: ${detailError()}</p>`)}
      ${when(showNotFound(), html`<p>detail error: product #${selected()} not found</p>`)}
      ${when(detailOk(), (d) => html`<h2>${d.title}</h2><p>${money(d.price)}</p><p>${d.description}</p>`)}
      ${when(!noneSelected(), html`<button data-testid="retry-detail" @click=${detail.reload()}>Retry</button>`)}
    </div>
  `;
});
