import { computed, defineComponent, html, repeat, when } from 'thane';
import {
  archive, entry, failure, notice, page, pages, reading, refresh, retry, rows, search, show,
} from './orders.store.js';

export const App = defineComponent(() => {
  const view = computed(() => {
    if (entry()) return rows().length > 0 ? 'rows' : 'no orders';
    if (failure() !== undefined) return `could not load orders: ${failure()}`;
    return 'loading orders';
  });
  const status = computed(() => {
    if (!entry()) return '';
    if (reading()) return 'refreshing';
    if (failure() !== undefined) return `could not refresh: ${failure()}`;
    return '';
  });
  const pager = computed(() => (entry() ? `Page ${page()} of ${pages()}` : `Page ${page()}`));
  const count = computed(() => {
    const total = entry()?.total;
    return total === undefined ? '' : `${total} ${total === 1 ? 'order' : 'orders'}`;
  });
  const canNext = computed(() => entry() !== undefined && page() < pages());
  const failed = computed(() => failure() !== undefined);

  show(1, '');

  return html`
    <input data-testid="search" value=${search()} @input=${(e) => show(1, (e.currentTarget as HTMLInputElement).value)} />
    <button data-testid="refresh" @click=${refresh()}>Refresh</button>
    <div data-testid="status">${status()}</div>
    <div data-testid="notice">${notice()}</div>
    <div data-testid="orders">
      ${when(
        view() === 'rows',
        html`<ul>
          ${repeat(
            rows(),
            (o) => html`<li><span data-testid="order">#${o.id} ${o.customer} R${o.amount.toFixed(2)}</span><button data-testid="archive" @click=${archive(o.id)}>Archive</button></li>`,
            { key: 'id' },
          )}
        </ul>`,
        html`<p>${view()}</p>`,
      )}
    </div>
    ${when(failed(), html`<button data-testid="retry" @click=${retry()}>Retry</button>`)}
    <button data-testid="prev" disabled=${page() <= 1} @click=${show(page() - 1, search())}>Prev</button>
    <button data-testid="next" disabled=${!canNext()} @click=${show(page() + 1, search())}>Next</button>
    <span data-testid="pager">${pager()}</span>
    <span data-testid="count">${count()}</span>
  `;
});
