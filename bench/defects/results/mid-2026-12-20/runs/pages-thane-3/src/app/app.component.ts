import { defineComponent, html, repeat, when } from 'thane';
import { answer, archive, failed, go, loading, notice, page, pages, readError, refresh, retry, rows, search, setSearch, start } from './orders.store.js';

start();

export const App = defineComponent(() => {
  return {
    template: html`
      <input data-testid="search" value=${search()} @input=${(e: Event) => setSearch((e.target as HTMLInputElement).value)} />
      <div data-testid="orders">
        ${when(
          answer(),
          when(
            rows().length === 0,
            html`<p>no orders</p>`,
            html`<ul>
              ${repeat(
                rows(),
                (o) => html`<li><span data-testid="order">#${o.id} ${o.customer} R${o.amount.toFixed(2)}</span><button data-testid="archive" @click=${archive(o.id)}>archive</button></li>`,
                { key: 'id' },
              )}
            </ul>`,
          ),
          when(failed(), html`<p>could not load orders: ${readError()}</p>`, html`<p>loading orders</p>`),
        )}
      </div>
      <p data-testid="status">${answer() ? (loading() ? 'refreshing' : failed() ? 'could not refresh: ' + readError() : '') : ''}</p>
      ${when(failed(), html`<button data-testid="retry" @click=${retry()}>retry</button>`)}
      <button data-testid="prev" disabled=${page() <= 1} @click=${go(page() - 1)}>prev</button>
      <button data-testid="next" disabled=${!answer() || page() >= pages()} @click=${go(page() + 1)}>next</button>
      <span data-testid="pager">${answer() ? 'Page ' + page() + ' of ' + pages() : 'Page ' + page()}</span>
      <span data-testid="count">${answer() ? answer()!.total + (answer()!.total === 1 ? ' order' : ' orders') : ''}</span>
      <button data-testid="refresh" @click=${refresh()}>refresh</button>
      <p data-testid="notice">${notice()}</p>
    `,
  };
});
