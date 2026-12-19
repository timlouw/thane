import { defineComponent, html, repeat, when } from 'thane';
import {
  answer, archive, countText, failure, next, nextDisabled, notice, page, pagerText, prev, read, refresh,
  rows, setSearch, status,
} from './orders.store.js';

export const App = defineComponent(() => ({
  template: html`
    <input data-testid="search" @input=${(e) => setSearch((e.currentTarget as HTMLInputElement).value)} />
    <button data-testid="refresh" @click=${refresh}>Refresh</button>
    <p data-testid="status">${status()}</p>
    <p data-testid="notice">${notice()}</p>
    ${when(failure() !== undefined, html`<button data-testid="retry" @click=${read}>Retry</button>`)}
    <div data-testid="orders">
      ${when(
        answer() !== undefined,
        html`${when(rows().length === 0, html`<p>no orders</p>`)}
          <ul>
            ${repeat(
              rows(),
              (o) => html`<li><span data-testid="order">#${o.id} ${o.customer} R${o.amount.toFixed(2)}</span><button data-testid="archive" @click=${archive(o.id)}>Archive</button></li>`,
              { key: 'id' },
            )}
          </ul>`,
        when(failure() !== undefined, html`<p>could not load orders: ${failure()}</p>`, html`<p>loading orders</p>`),
      )}
    </div>
    <button data-testid="prev" disabled=${page() <= 1 ? '' : null} @click=${prev}>Prev</button>
    <span data-testid="pager">${pagerText()}</span>
    <span data-testid="count">${countText()}</span>
    <button data-testid="next" disabled=${nextDisabled() ? '' : null} @click=${next}>Next</button>
  `,
  onMount: () => read(),
}));
