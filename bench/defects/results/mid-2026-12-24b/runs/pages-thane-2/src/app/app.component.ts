import { defineComponent, html, repeat, when } from 'thane';
import {
  answer, archive, count, failure, go, hasNext, keep, notice, page, pager, reading, refresh, rows, search, status, type,
} from './orders.store.js';

export const App = defineComponent(
  () => html`
    <input data-testid="search" aria-label="Search" value=${search()} @input=${(e) => type(e.currentTarget.value)} />
    <button data-testid="refresh" @click=${refresh()}>refresh</button>
    <p data-testid="status">${status()}</p>
    <p data-testid="notice">${notice()}</p>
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
              { key: 'id', empty: html`<li>no orders</li>` },
            )}
          </ul>
        `,
        when(
          failure(),
          (error) => html`<p>could not load orders: ${error.message}</p>`,
          html`<p>loading orders</p>`,
        ),
      )}
    </div>
    ${when(failure(), html`<button data-testid="retry" @click=${reading.reload()}>retry</button>`)}
    <button data-testid="prev" disabled=${page() === 1} @click=${go(-1)}>prev</button>
    <span data-testid="pager">${pager()}</span>
    <button data-testid="next" disabled=${!hasNext()} @click=${go(1)}>next</button>
    <span data-testid="count">${count()}</span>
    ${when(keep.error(), (error) => html`<p>${error.message}</p>`)}
  `,
);
