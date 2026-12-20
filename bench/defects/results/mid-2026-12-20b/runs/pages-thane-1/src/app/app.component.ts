import { computed, defineComponent, html, repeat, when } from 'thane';
import {
  archive, busy, entry, failure, notice, page, pages, refresh, rows, search, show,
} from './orders.store.js';

export const App = defineComponent(() => {
  show(1, '');
  const status = computed(() =>
    entry() === undefined ? '' : failure() !== undefined ? `could not refresh: ${failure()}` : busy() ? 'refreshing' : '',
  );
  const pager = computed(() => (entry() === undefined ? `Page ${page()}` : `Page ${page()} of ${pages()}`));
  const count = computed(() => {
    const total = entry()?.total;
    return total === undefined ? '' : total === 1 ? '1 order' : `${total} orders`;
  });
  const nextOff = computed(() => entry() === undefined || page() >= pages());
  const loadFailed = computed(() => (entry() === undefined ? failure() : undefined));
  return html`
    <input data-testid="search" @input=${(e: Event) => show(1, (e.target as HTMLInputElement).value)} />
    <button data-testid="refresh" @click=${refresh}>refresh</button>
    <div data-testid="orders">
      ${when(
        entry() === undefined,
        when(
          loadFailed() !== undefined,
          html`<p>could not load orders: ${loadFailed()}</p>`,
          html`<p>loading orders</p>`,
        ),
        when(
          rows().length === 0,
          html`<p>no orders</p>`,
          html`<ul>
            ${repeat(
              rows(),
              (order) => html`<li>
                <span data-testid="order">#${order.id} ${order.customer} R${order.amount.toFixed(2)}</span>
                <button data-testid="archive" @click=${archive(order.id)}>archive</button>
              </li>`,
              { key: 'id' },
            )}
          </ul>`,
        ),
      )}
    </div>
    <p data-testid="status">${status()}</p>
    ${when(failure() !== undefined, html`<button data-testid="retry" @click=${show(page(), search())}>retry</button>`)}
    <button data-testid="prev" disabled=${page() <= 1} @click=${show(page() - 1, search())}>prev</button>
    <button data-testid="next" disabled=${nextOff()} @click=${show(page() + 1, search())}>next</button>
    <span data-testid="pager">${pager()}</span>
    <span data-testid="count">${count()}</span>
    <p data-testid="notice">${notice()}</p>
  `;
});
