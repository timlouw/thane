import { defineComponent, html, repeat, when } from 'thane';
import {
  archive,
  canRetry,
  countText,
  goNext,
  goPrev,
  nextDisabled,
  notice,
  ordersText,
  pagerText,
  prevDisabled,
  refresh,
  retry,
  rows,
  search,
  statusText,
} from './orders.store.js';

export const App = defineComponent(() => ({
  template: html`
    <main>
      <h1>Orders</h1>
      <input data-testid="search" bind:value=${search} />
      <div data-testid="orders">
        <p>${ordersText()}</p>
        <ul>
          ${repeat(
            rows(),
            (row) => html`
              <li>
                <span data-testid="order">#${row.id} ${row.customer} R${row.amount.toFixed(2)}</span>
                <button data-testid="archive" @click=${archive(row.id)}>Archive</button>
              </li>
            `,
            { key: 'id' },
          )}
        </ul>
      </div>
      <nav>
        <button data-testid="prev" disabled=${prevDisabled()} @click=${goPrev}>Previous</button>
        <span data-testid="pager">${pagerText()}</span>
        <button data-testid="next" disabled=${nextDisabled()} @click=${goNext}>Next</button>
      </nav>
      <p data-testid="count">${countText()}</p>
      <button data-testid="refresh" @click=${refresh}>Refresh</button>
      ${when(canRetry(), html`<button data-testid="retry" @click=${retry}>Retry</button>`)}
      <p data-testid="status">${statusText()}</p>
      <p data-testid="notice">${notice()}</p>
    </main>
  `,
}));
