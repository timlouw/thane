import { defineComponent, html, repeat, when } from 'thane';
import {
  answer, archive, canRetry, failedLoad, goTo, loading, notice, page, pages, read, refresh, rows, search, setSearch,
  status, total,
} from './orders.store.js';

export const App = defineComponent(() => {
  read();
  return {
    template: html`
      <input data-testid="search" value=${search()} @input=${(e) => setSearch((e.currentTarget as HTMLInputElement).value)} />
      <button data-testid="refresh" @click=${refresh}>Refresh</button>
      <div data-testid="status">${status()}</div>
      <div data-testid="notice">${notice()}</div>
      <div data-testid="orders">
        ${when(loading(), html`<p>loading orders</p>`,
          when(failedLoad() !== undefined, html`<p>could not load orders: ${failedLoad()}</p>`,
            when(rows().length === 0, html`<p>no orders</p>`)))}
        <ul>
          ${repeat(
            rows(),
            (order) => html`<li><span data-testid="order">#${order.id} ${order.customer} R${order.amount.toFixed(2)}</span><button data-testid="archive" @click=${archive(order.id)}>Archive</button></li>`,
            { key: 'id' },
          )}
        </ul>
      </div>
      ${when(canRetry(), html`<button data-testid="retry" @click=${read}>Retry</button>`)}
      <button data-testid="prev" disabled=${page() <= 1} @click=${goTo(page() - 1)}>Prev</button>
      <button data-testid="next" disabled=${!answer() || page() >= pages()} @click=${goTo(page() + 1)}>Next</button>
      <div data-testid="pager">${answer() ? `Page ${page()} of ${pages()}` : `Page ${page()}`}</div>
      <div data-testid="count">${answer() ? `${total()} ${total() === 1 ? 'order' : 'orders'}` : ''}</div>
    `,
  };
});
