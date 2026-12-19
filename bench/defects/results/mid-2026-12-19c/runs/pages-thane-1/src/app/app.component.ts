import { defineComponent, html, repeat, when } from 'thane';
import {
  archive, count, go, load, loadError, nextOff, notice, pager, prevOff, refresh, rows, search, setSearch, showRetry,
  status, view,
} from './orders.store.js';

export const App = defineComponent(() => ({
  template: html`
    <input data-testid="search" value=${search()} @input=${(e: Event) => setSearch((e.target as HTMLInputElement).value)} />
    <button data-testid="refresh" @click=${refresh}>Refresh</button>
    <div data-testid="orders">
      ${when(
        view() === 'rows',
        html`<ul>
          ${repeat(
            rows(),
            (o) => html`<li><span data-testid="order">#${o.id} ${o.customer} R${o.amount.toFixed(2)}</span><button data-testid="archive" @click=${archive(o.id)}>Archive</button></li>`,
            { key: 'id', empty: html`<li>no orders</li>` },
          )}
        </ul>`,
        when(view() === 'loading', html`<p>loading orders</p>`, html`<p>${loadError()}</p>`),
      )}
    </div>
    <p data-testid="status">${status()}</p>
    ${when(showRetry(), html`<button data-testid="retry" @click=${load}>Retry</button>`)}
    <button data-testid="prev" disabled=${prevOff()} @click=${go(-1)}>Prev</button>
    <button data-testid="next" disabled=${nextOff()} @click=${go(1)}>Next</button>
    <span data-testid="pager">${pager()}</span>
    <span data-testid="count">${count()}</span>
    <p data-testid="notice">${notice()}</p>
  `,
  onMount: () => load(),
}));
