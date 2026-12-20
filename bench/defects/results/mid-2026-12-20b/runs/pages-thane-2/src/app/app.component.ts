import { defineComponent, html, repeat, when } from 'thane';
import { archive, busy, entry, failure, go, load, notice, page, pages, refresh, rows, search, setSearch, total } from './orders.store.js';

export const App = defineComponent(() => {
  load();
  return html`
    <input
      data-testid="search"
      value=${search()}
      @input=${(e: Event) => setSearch((e.target as HTMLInputElement).value)}
    />
    <button data-testid="refresh" @click=${refresh}>Refresh</button>
    <div data-testid="orders">
      ${when(
        entry(),
        html`
          <ul>
            ${repeat(
              rows(),
              (order) => html`
                <li>
                  <span data-testid="order">#${order.id} ${order.customer} R${order.amount.toFixed(2)}</span>
                  <button data-testid="archive" @click=${archive(order.id)}>Archive</button>
                </li>
              `,
              { key: 'id', empty: html`<li>no orders</li>` },
            )}
          </ul>
        `,
        when(failure(), (f) => html`<p>could not load orders: ${f.message}</p>`, html`<p>loading orders</p>`),
      )}
    </div>
    <p data-testid="status">
      ${when(entry() && busy(), html`refreshing`, when(entry() && failure(), (f) => html`could not refresh: ${f.message}`))}
    </p>
    ${when(failure(), html`<button data-testid="retry" @click=${load}>Retry</button>`)}
    <button data-testid="prev" disabled=${page() <= 1} @click=${go(page() - 1)}>Prev</button>
    <button data-testid="next" disabled=${!entry() || page() >= pages()} @click=${go(page() + 1)}>Next</button>
    <p data-testid="pager">${entry() ? `Page ${page()} of ${pages()}` : `Page ${page()}`}</p>
    <p data-testid="count">${entry() ? `${total()} ${total() === 1 ? 'order' : 'orders'}` : ''}</p>
    <p data-testid="notice">${notice()}</p>
  `;
});
