import { defineComponent, html, repeat, when } from 'thane';
import type { Order } from '../api.js';
import {
  answer,
  archive,
  countText,
  message,
  notice,
  pagerText,
  page,
  pages,
  refresh,
  remember,
  retry,
  retryShown,
  rows,
  search,
  status,
} from './orders.store.js';

const label = (order: Order) => `#${order.id} ${order.customer} R${order.amount.toFixed(2)}`;

export const App = defineComponent(
  () => html`
    <main>
      <h1>Orders</h1>
      <input data-testid="search" bind:value=${search} />
      <button data-testid="refresh" @click=${refresh}>Refresh</button>
      <p data-testid="status">${status()}</p>
      <section data-testid="orders">
        <ul>
          ${repeat(
            rows(),
            (order) => html`
              <li>
                <span data-testid="order">${label(order)}</span>
                <button data-testid="archive" @click=${() => archive(order.id)}>Archive</button>
              </li>
            `,
            { key: 'id' },
          )}
        </ul>
        <p>${message()}</p>
      </section>
      ${when(retryShown(), html`<button data-testid="retry" @click=${retry}>Retry</button>`)}
      ${when(remember.error(), (error) => html`<p>could not save the orders: ${error.message}</p>`)}
      <nav>
        <button data-testid="prev" disabled=${page() === 1} @click=${() => page(page() - 1)}>Prev</button>
        <span data-testid="pager">${pagerText()}</span>
        <button data-testid="next" disabled=${answer() === undefined || page() >= pages()} @click=${() => page(page() + 1)}>Next</button>
      </nav>
      <p data-testid="count">${countText()}</p>
      <p data-testid="notice">${notice()}</p>
    </main>
  `,
);
