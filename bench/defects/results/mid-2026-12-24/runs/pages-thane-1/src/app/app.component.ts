import { action, batch, computed, defineComponent, html, repeat, signal, when } from 'thane';
import { archiveOrder } from '../api.js';
import { createCache, keyOf } from './orders.cache.js';

const PAGE_SIZE = 5;

export const App = defineComponent(() => {
  const page = signal(1);
  const search = signal('');
  // A refresh replaces the cache: answers still in the air go to the old one, and are dropped with it
  const cache = signal(createCache());
  // Orders whose archive is in the air or was accepted
  const archived = signal<ReadonlySet<number>>(new Set());
  const notice = signal('');

  // The read of the page shown. The newest run wins, so its loading() and error() are about that page
  const read = computed(async () => await cache().read(page(), search()));

  const view = computed(() => {
    const key = keyOf(page(), search());
    // The cache is not reactive: these say when a read has ended
    read();
    const loading = read.loading();
    const error = read.error();
    const answer = cache().get(key);
    return { answer, loading, error };
  });
  const answer = computed(() => view().answer);
  const rows = computed(() => (answer()?.rows ?? []).filter((order) => !archived().has(order.id)));
  const pages = computed(() => Math.max(1, Math.ceil((answer()?.total ?? 0) / PAGE_SIZE)));
  const pager = computed(() => (answer() ? `Page ${page()} of ${pages()}` : `Page ${page()}`));
  const count = computed(() => {
    const total = answer()?.total;
    if (total === undefined) return '';
    return total === 1 ? '1 order' : `${total} orders`;
  });
  const status = computed(() => {
    const { answer, loading, error } = view();
    if (!answer) return '';
    if (loading) return 'refreshing';
    return error ? `could not refresh: ${error.message}` : '';
  });
  const message = computed(() => {
    const { error } = view();
    return error ? `could not load orders: ${error.message}` : 'loading orders';
  });

  const type = (text: string) => {
    batch(() => {
      page(1);
      search(text);
    });
  };
  const refresh = () => {
    batch(() => {
      notice('');
      cache(createCache());
    });
  };
  const archive = action(async (id: number) => {
    batch(() => {
      notice('');
      archived(new Set([...archived(), id]));
    });
    try {
      await archiveOrder(id);
      read.reload();
    } catch (error) {
      batch(() => {
        archived(new Set([...archived()].filter((other) => other !== id)));
        notice(`could not archive #${id}: ${error instanceof Error ? error.message : String(error)}`);
      });
    }
  });

  const empty = html`<li>no orders</li>`;

  return html`
    <input
      data-testid="search"
      aria-label="Search orders"
      value=${search()}
      @input=${(e) => type(e.currentTarget.value)}
    />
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
              { key: 'id', empty },
            )}
          </ul>
        `,
        html`<p>${message()}</p>`,
      )}
    </div>
    ${when(read.error(), html`<button data-testid="retry" @click=${read.reload()}>retry</button>`)}
    <button data-testid="prev" disabled=${page() === 1} @click=${page(page() - 1)}>prev</button>
    <span data-testid="pager">${pager()}</span>
    <button data-testid="next" disabled=${!answer() || page() >= pages()} @click=${page(page() + 1)}>next</button>
    <p data-testid="count">${count()}</p>
  `;
});
