import { defineComponent, html, repeat, when } from 'thane';
import { archive, notice, page, reading, refresh, search, show, type, view } from './orders.store.js';

export const App = defineComponent(
  () => html`
    <h1>Orders</h1>
    <input data-testid="search" aria-label="Search" value=${search()} @input=${(e) => type(e.currentTarget.value)} />
    <button data-testid="refresh" @click=${refresh()}>refresh</button>

    <p data-testid="status">
      ${view().answer === undefined ? '' : view().loading ? 'refreshing' : view().failure ? `could not refresh: ${view().failure}` : ''}
    </p>
    <p data-testid="notice">${notice()}</p>
    ${when(view().failure !== '', html`<button data-testid="retry" @click=${reading.reload()}>retry</button>`)}

    <div data-testid="orders">
      ${when(view().answer === undefined && view().failure === '', html`<p>loading orders</p>`)}
      ${when(
        view().answer === undefined && view().failure !== '',
        html`<p>could not load orders: ${view().failure}</p>`,
      )}
      ${when(view().answer !== undefined && view().rows.length === 0, html`<p>no orders</p>`)}
      <ul>
        ${repeat(
          view().rows,
          (order) => html`
            <li>
              <span data-testid="order">#${order.id} ${order.customer} R${order.amount.toFixed(2)}</span>
              <button data-testid="archive" @click=${archive(order.id)}>archive</button>
            </li>
          `,
          { key: 'id' },
        )}
      </ul>
    </div>

    <button data-testid="prev" disabled=${page() === 1} @click=${show(page() - 1)}>prev</button>
    <span data-testid="pager">Page ${page()}${view().answer === undefined ? '' : ` of ${view().pages}`}</span>
    <button data-testid="next" disabled=${page() >= view().pages} @click=${show(page() + 1)}>next</button>
    <p data-testid="count">
      ${view().answer === undefined ? '' : view().answer?.total === 1 ? '1 order' : `${view().answer?.total} orders`}
    </p>
  `,
);
