import { defineComponent, html, repeat, when } from 'thane';
import type { Order } from '../api.js';
import {
  archive,
  atFirst,
  canNext,
  canRetry,
  count,
  message,
  notice,
  pager,
  refresh,
  retry,
  rows,
  show,
  status,
  view,
} from './orders.store.js';

export const App = defineComponent(() => {
  const typed = (event: Event) => show(1, (event.currentTarget as HTMLInputElement).value);
  const prev = () => show(view().page - 1, view().search);
  const next = () => show(view().page + 1, view().search);
  const label = (order: Order) => `#${order.id} ${order.customer} R${order.amount.toFixed(2)}`;

  return html`
    <main>
      <input data-testid="search" @input=${typed} />
      <div data-testid="orders">
        <ul>
          ${repeat(
            rows(),
            (order) => html`<li>
              <span data-testid="order">${label(order)}</span>
              <button data-testid="archive" @click=${archive(order)}>archive</button>
            </li>`,
            { key: 'id' },
          )}
        </ul>
        <p>${message()}</p>
      </div>
      <p data-testid="status">${status()}</p>
      ${when(canRetry(), html`<button data-testid="retry" @click=${retry}>retry</button>`)}
      <p data-testid="notice">${notice()}</p>
      <nav>
        <button data-testid="prev" disabled=${atFirst()} @click=${prev}>prev</button>
        <span data-testid="pager">${pager()}</span>
        <button data-testid="next" disabled=${!canNext()} @click=${next}>next</button>
        <span data-testid="count">${count()}</span>
      </nav>
      <button data-testid="refresh" @click=${refresh}>refresh</button>
    </main>
  `;
});
