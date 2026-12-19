import { defineComponent, html, repeat, when } from 'thane';
import {
  archive, countText, current, failed, failure, goTo, hasNext, load, notice, page, pagerText, refresh, rows,
  search, setSearch, statusText,
} from './orders.store.js';

export const App = defineComponent(() => {
  const empty = html`<li>no orders</li>`;
  const onSearch = (e: Event) => setSearch((e.target as HTMLInputElement).value);
  load();
  return html`
    <h1>Orders</h1>
    <input data-testid="search" value=${search()} @input=${onSearch} />
    <button data-testid="refresh" @click=${refresh}>Refresh</button>
    <div data-testid="orders">
      ${when(
        current(),
        html`<ul>
          ${repeat(
            rows(),
            (order) => html`<li>
              <span data-testid="order">#${order.id} ${order.customer} R${order.amount.toFixed(2)}</span>
              <button data-testid="archive" @click=${archive(order.id)}>Archive</button>
            </li>`,
            { key: 'id', empty },
          )}
        </ul>`,
        when(failed(), html`<p>could not load orders: ${failure()}</p>`, html`<p>loading orders</p>`),
      )}
    </div>
    <p data-testid="status">${statusText()}</p>
    <p data-testid="notice">${notice()}</p>
    ${when(failed(), html`<button data-testid="retry" @click=${load}>Retry</button>`)}
    <button data-testid="prev" disabled=${page() <= 1} @click=${goTo(page() - 1)}>Prev</button>
    <span data-testid="pager">${pagerText()}</span>
    <button data-testid="next" disabled=${!hasNext()} @click=${goTo(page() + 1)}>Next</button>
    <span data-testid="count">${countText()}</span>
  `;
});
