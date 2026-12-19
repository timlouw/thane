import { defineComponent, html, repeat, when } from 'thane';
import {
  archive, canNext, canRetry, countText, loadError, next, notice, page, pagerText, prev, refresh, retry, rows,
  search, setSearch, showLoading, status,
} from './orders.store.js';

export const App = defineComponent(() => html`
  <input data-testid="search" value=${search()} @input=${(e: Event) => setSearch((e.currentTarget as HTMLInputElement).value)} />
  <button data-testid="refresh" @click=${refresh}>Refresh</button>
  <div data-testid="orders">
    ${when(showLoading(), html`<p>loading orders</p>`, when(loadError() !== undefined, html`<p>could not load orders: ${loadError()}</p>`, html`
      ${when(rows().length === 0, html`<p>no orders</p>`)}
      <ul>
        ${repeat(rows(), (order) => html`<li><span data-testid="order">#${order.id} ${order.customer} R${order.amount.toFixed(2)}</span> <button data-testid="archive" @click=${archive(order.id)}>Archive</button></li>`, { key: 'id' })}
      </ul>
    `))}
  </div>
  <p data-testid="status">${status()}</p>
  <p data-testid="notice">${notice()}</p>
  ${when(canRetry(), html`<button data-testid="retry" @click=${retry}>Retry</button>`)}
  <button data-testid="prev" disabled=${page() <= 1} @click=${prev}>Prev</button>
  <span data-testid="pager">${pagerText()}</span>
  <button data-testid="next" disabled=${!canNext()} @click=${next}>Next</button>
  <span data-testid="count">${countText()}</span>
`);
