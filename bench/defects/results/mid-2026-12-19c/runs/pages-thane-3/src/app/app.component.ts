import { defineComponent, html, repeat, when } from 'thane';
import {
  answer, archive, goTo, message, notice, page, pages, failure, loading, read, refresh, rows, search, setSearch, status,
} from './orders.store.js';

const money = (n: number) => `R${n.toFixed(2)}`;

export const App = defineComponent(() => ({
  template: html`
    <input data-testid="search" value=${search()} @input=${(e: Event) => setSearch((e.target as HTMLInputElement).value)} />
    <button data-testid="refresh" @click=${refresh}>Refresh</button>
    <ul data-testid="orders">
      ${repeat(
        rows(),
        (o) => html`<li><span data-testid="order">#${o.id} ${o.customer} ${money(o.amount)}</span><button data-testid="archive" @click=${archive(o.id)}>Archive</button></li>`,
        { key: 'id' },
      )}
      ${when(message(), (m) => html`<li>${m}</li>`)}
    </ul>
    <p data-testid="status">${status()}</p>
    <p data-testid="notice">${notice()}</p>
    ${when(failure() !== undefined && !loading(), html`<button data-testid="retry" @click=${read}>Retry</button>`)}
    <button data-testid="prev" disabled=${page() <= 1} @click=${goTo(page() - 1)}>Prev</button>
    <button data-testid="next" disabled=${!answer() || page() >= pages()} @click=${goTo(page() + 1)}>Next</button>
    <p data-testid="pager">${answer() ? `Page ${page()} of ${pages()}` : `Page ${page()}`}</p>
    <p data-testid="count">${answer() ? `${answer()?.total} ${answer()?.total === 1 ? 'order' : 'orders'}` : ''}</p>
  `,
  onMount: () => read(),
}));
