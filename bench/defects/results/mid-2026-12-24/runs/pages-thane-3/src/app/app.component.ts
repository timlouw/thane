import { computed, defineComponent, html, repeat, when } from 'thane';
import {
  answer,
  archive,
  failure,
  notice,
  page,
  pages,
  reading,
  refresh,
  retry,
  rows,
  search,
  show,
  type,
} from './orders.store.js';

export const App = defineComponent(() => {
  const missing = computed(() =>
    failure() === undefined ? 'loading orders' : `could not load orders: ${failure()}`,
  );
  const status = computed(() => {
    if (!answer()) return '';
    if (reading()) return 'refreshing';
    return failure() === undefined ? '' : `could not refresh: ${failure()}`;
  });
  const pager = computed(() => (answer() ? `Page ${page()} of ${pages()}` : `Page ${page()}`));
  const count = computed(() => {
    const total = answer()?.total;
    if (total === undefined) return '';
    return total === 1 ? '1 order' : `${total} orders`;
  });
  const empty = html`<li>no orders</li>`;

  return html`
    <input data-testid="search" value=${search()} @input=${(e) => type(e.currentTarget.value)} />
    <button data-testid="refresh" @click=${refresh()}>refresh</button>
    <p data-testid="status">${status()}</p>
    <p data-testid="notice">${notice()}</p>
    ${when(failure() !== undefined, html`<button data-testid="retry" @click=${retry()}>retry</button>`)}
    <div data-testid="orders">
      ${when(
        answer(),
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
              { key: 'id', empty },
            )}
          </ul>
        `,
        html`<p>${missing()}</p>`,
      )}
    </div>
    <button data-testid="prev" disabled=${page() === 1} @click=${show(page() - 1)}>prev</button>
    <span data-testid="pager">${pager()}</span>
    <button data-testid="next" disabled=${!answer() || page() >= pages()} @click=${show(page() + 1)}>next</button>
    <span data-testid="count">${count()}</span>
  `;
});
