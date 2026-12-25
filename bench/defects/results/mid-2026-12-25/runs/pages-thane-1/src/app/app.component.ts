import { action, batch, computed, defineComponent, html, repeat, signal, when } from 'thane';
import { archiveOrder, type Order } from '../api.js';
import { dropPages, keptPage, readPage } from './order-pages.js';

export const App = defineComponent(() => {
  const search = signal('');
  const page = signal(1);
  const reads = signal(0); // changed to read the page shown again
  const archived = signal<ReadonlySet<number>>(new Set<number>()); // in the air or accepted
  const notice = signal('');

  // Reads the page shown; its value says how the latest read ended
  const outcome = computed(async () => {
    const number = page();
    const text = search();
    reads();
    try {
      await readPage(number, text);
      return { failure: undefined };
    } catch (error) {
      return { failure: (error as Error).message };
    }
  });

  const answer = computed(() => {
    // the kept answers change as a read ends, or on refresh
    reads();
    outcome.loading();
    outcome();
    return keptPage(page(), search());
  });
  const failure = computed(() => (outcome.loading() ? undefined : outcome()?.failure));
  const rows = computed(() => answer()?.rows.filter((order) => !archived().has(order.id)) ?? []);
  const pages = computed(() => Math.max(1, Math.ceil((answer()?.total ?? 0) / 5)));
  const count = computed(() => {
    const total = answer()?.total;
    return total === undefined ? '' : `${total} ${total === 1 ? 'order' : 'orders'}`;
  });
  const status = computed(() => {
    if (!answer()) return '';
    if (outcome.loading()) return 'refreshing';
    const message = failure();
    return message === undefined ? '' : `could not refresh: ${message}`;
  });

  const readAgain = () => reads(reads() + 1);

  const type = (text: string) => {
    if (text === search()) return;
    batch(() => {
      search(text);
      page(1);
    });
  };

  const refresh = () => {
    dropPages();
    batch(() => {
      notice('');
      readAgain();
    });
  };

  const archive = action(async (order: Order) => {
    batch(() => {
      notice('');
      archived(new Set([...archived(), order.id]));
    });
    try {
      await archiveOrder(order.id);
    } catch (error) {
      batch(() => {
        archived(new Set([...archived()].filter((id) => id !== order.id)));
        notice(`could not archive #${order.id}: ${(error as Error).message}`);
      });
      return;
    }
    readAgain();
  });

  return html`
    <input data-testid="search" value=${search()} @input=${(e) => type(e.currentTarget.value)} />
    <button data-testid="refresh" @click=${refresh}>refresh</button>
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
                  <button data-testid="archive" @click=${archive(order)}>archive</button>
                </li>
              `,
              { key: 'id', empty: html`<li>no orders</li>` },
            )}
          </ul>
        `,
        html`<p>${failure() === undefined ? 'loading orders' : `could not load orders: ${failure()}`}</p>`,
      )}
    </div>
    ${when(failure() !== undefined, html`<button data-testid="retry" @click=${readAgain}>retry</button>`)}
    <button data-testid="prev" disabled=${page() === 1} @click=${page(page() - 1)}>prev</button>
    <span data-testid="pager">${answer() ? `Page ${page()} of ${pages()}` : `Page ${page()}`}</span>
    <button data-testid="next" disabled=${!answer() || page() >= pages()} @click=${page(page() + 1)}>next</button>
    <p data-testid="count">${count()}</p>
  `;
});
