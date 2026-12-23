import { computed, defineComponent, html, signal, when } from 'thane';
import { later } from '../shared/async-store.js';
import { expose } from '../shared/expose.js';

type Product = { id: number; title: string; price: number };

const price = (amount: number): string => `R${amount.toFixed(2)}`;

// A `when()` whose condition stands on the state of an async computed, and whose branch calls a
// function on the value. Selecting another product starts the next load while the branch is on screen: the
// branch goes before anything in it reads the value again, so `price()` is never given the price of `false`.
export const FindingsBranchOfLoad = defineComponent(() => {
  const selected = signal<number | null>(null);
  const detail = computed(async (signal) => {
    const id = selected();
    if (id === null) return null;
    return later<Product>({ id, title: `product ${id}`, price: id * 10 }, signal);
  });
  expose('branchOfLoad', { selected });
  return html`
    ${when(selected() !== null && detail.loading(), html`<p class="load-loading">loading #${selected()}</p>`)}
    ${when(
      selected() !== null && !detail.loading() && !detail.error() && detail(),
      (product) => html`<p class="load-detail">${product.title} ${price(product.price)}</p>`,
    )}
  `;
});
