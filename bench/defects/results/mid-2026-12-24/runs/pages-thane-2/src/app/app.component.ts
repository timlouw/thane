import { computed, defineComponent, html, repeat, when } from 'thane';
import { archive, latest, notice, page, pages, refresh, search, searchFor, shown } from './orders.store.js';

export const App = defineComponent(() => {
  // the message of the failed read, when the latest read of the page shown failed
  const failure = computed(() => (latest.loading() ? undefined : latest.error()?.message));
  const message = computed(() => (failure() !== undefined ? `could not load orders: ${failure()}` : 'loading orders'));
  const status = computed(() => {
    if (!shown()) return '';
    if (latest.loading()) return 'refreshing';
    return failure() === undefined ? '' : `could not refresh: ${failure()}`;
  });
  const pager = computed(() => (shown() ? `Page ${page()} of ${pages()}` : `Page ${page()}`));
  const count = computed(() => {
    const total = shown()?.total;
    if (total === undefined) return '';
    return total === 1 ? '1 order' : `${total} orders`;
  });
  const rows = computed(() => shown()?.rows ?? []);

  return html`
    <input data-testid="search" value=${search()} @input=${(e) => searchFor(e.currentTarget.value)} />
    <button data-testid="refresh" @click=${refresh()}>refresh</button>
    <p data-testid="status">${status()}</p>
    <p data-testid="notice">${notice()}</p>
    ${when(failure() !== undefined, html`<button data-testid="retry" @click=${latest.reload()}>retry</button>`)}
    <div data-testid="orders">
      ${when(
        shown(),
        html`
          <ul>
            ${repeat(
              rows(),
              (order) => html`
                <li>
                  <span data-testid="order">#${order.id} ${order.customer} R${order.amount.toFixed(2)}</span>
                  <button data-testid="archive" @click=${archive(order.id)}>archive</button>
                </li>
              `,
              { key: 'id', empty: html`<li>no orders</li>` },
            )}
          </ul>
        `,
        html`<p>${message()}</p>`,
      )}
    </div>
    <button data-testid="prev" disabled=${page() === 1} @click=${page(page() - 1)}>prev</button>
    <span data-testid="pager">${pager()}</span>
    <button data-testid="next" disabled=${!shown() || page() >= pages()} @click=${page(page() + 1)}>next</button>
    <span data-testid="count">${count()}</span>
  `;
});
