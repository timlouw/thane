import { computed, defineComponent, html, signal, when } from 'thane';
import { later } from '../shared/async-store.js';
import { expose } from '../shared/expose.js';

type Product = { id: number; title: string; price: number };

const price = (amount: number): string => `R${amount.toFixed(2)}`;

// Finding 12: a `when()` whose condition stands on the state of an async computed, and whose branch calls a
// function on the value. Selecting another product starts the next load while the branch is on screen: the
// branch goes before anything in it reads the value again, so `price()` is never given the price of `false`.
export const Finding12 = defineComponent('finding-12', () => {
  const selected = signal<number | null>(null);
  const detail = computed(async (signal) => {
    const id = selected();
    if (id === null) return null;
    return later<Product>({ id, title: `product ${id}`, price: id * 10 }, signal);
  });
  expose('finding12', { selected });
  return html`
    ${when(selected() !== null && detail.loading(), html`<p class="f12-loading">loading #${selected()}</p>`)}
    ${when(
      selected() !== null && !detail.loading() && !detail.error() && detail(),
      (product) => html`<p class="f12-detail">${product.title} ${price(product.price)}</p>`,
    )}
  `;
});
