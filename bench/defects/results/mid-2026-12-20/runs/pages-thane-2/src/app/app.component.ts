import { defineComponent, html, repeat, when } from 'thane';
import {
  answer, archive, failure, hasAnswer, hasNext, notice, next, page, pages, prev, reading, refresh, retry, search,
  shownRows,
} from './orders.store.js';

const money = (n: number): string => `R${n.toFixed(2)}`;

export const App = defineComponent(() => html`
  <input data-testid="search" bind:value=${search} />
  <button data-testid="refresh" @click=${refresh}>Refresh</button>
  <div data-testid="orders">
    ${when(
      hasAnswer(),
      html`
        <ul>
          ${repeat(
            shownRows(),
            (order) => html`
              <li>
                <span data-testid="order">#${order.id} ${order.customer} ${money(order.amount)}</span>
                <button data-testid="archive" @click=${archive(order.id)}>Archive</button>
              </li>
            `,
            { key: 'id' },
          )}
        </ul>
        ${when(shownRows().length === 0, html`<p>no orders</p>`)}
      `,
      when(failure() !== undefined, html`could not load orders: ${failure()}`, html`loading orders`),
    )}
  </div>
  <p data-testid="status">${when(
    reading() && hasAnswer(),
    html`refreshing`,
    when(failure() !== undefined && hasAnswer(), html`could not refresh: ${failure()}`),
  )}</p>
  ${when(failure() !== undefined, html`<button data-testid="retry" @click=${retry}>Retry</button>`)}
  <button data-testid="prev" disabled=${page() <= 1} @click=${prev}>Prev</button>
  <button data-testid="next" disabled=${!hasNext()} @click=${next}>Next</button>
  <span data-testid="pager">${when(hasAnswer(), html`Page ${page()} of ${pages()}`, html`Page ${page()}`)}</span>
  <span data-testid="count">${when(hasAnswer(), html`${answer()?.total ?? 0} ${answer()?.total === 1 ? 'order' : 'orders'}`)}</span>
  <p data-testid="notice">${notice()}</p>
`);
