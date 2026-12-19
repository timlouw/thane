// The reference orders in Thane. The page shown is an async computed of the page and the search: when either
// changes a new run starts and the run before is dropped, so only the answer for what is shown arrives. An effect
// keeps each answer under its page and search, and the list shows what is kept for what is shown, while the computed
// reads it again (`loading()`) or after its read failed (`error()`). The archives in the air or accepted are a signal
// the action writes, and are left out of every answer.
import { action, batch, computed, defineComponent, effect, html, repeat, signal, untrack, when } from 'thane';
import { type OrderPage, archiveOrder, fetchOrders } from '../api.js';

const PER_PAGE = 5;
const amount = (value: number): string => `R${value.toFixed(2)}`;

export const App = defineComponent(() => {
  const page = signal(1);
  const search = signal('');
  const key = computed(() => `${page()}\n${search()}`);

  const current = computed(async () => {
    const read = key();
    const answer = await fetchOrders(page(), search());
    return { key: read, answer };
  });
  // The latest answer for each page and search
  const kept = signal<Record<string, OrderPage>>({});
  effect(() => {
    const loaded = current();
    if (loaded !== undefined) untrack(() => kept({ ...kept(), [loaded.key]: loaded.answer }));
  });
  const shown = computed(() => kept()[key()]);

  const archived = signal<number[]>([]);
  const rows = computed(() => (shown()?.rows ?? []).filter((order) => !archived().includes(order.id)));
  const pages = computed(() => Math.max(1, Math.ceil((shown()?.total ?? 0) / PER_PAGE)));
  const status = computed(() => {
    if (shown() === undefined) return '';
    if (current.loading()) return 'refreshing';
    const failed = current.error();
    return failed ? `could not refresh: ${failed.message}` : '';
  });
  const failed = computed(() => !current.loading() && current.error() !== undefined);
  const count = computed(() => {
    const total = shown()?.total;
    return total === undefined ? '' : total === 1 ? '1 order' : `${total} orders`;
  });

  const archive = action(async (id: number) => {
    archived([...archived(), id]);
    try {
      await archiveOrder(id);
    } catch (thrown) {
      archived(archived().filter((one) => one !== id));
      throw new Error(`could not archive #${id}: ${(thrown as Error).message}`);
    }
    current.reload();
  });
  // A refresh takes the message away: the failure it was of
  const dismissed = signal<Error | undefined>(undefined);
  const notice = computed(() => {
    const failure = archive.error();
    return failure === undefined || failure === dismissed() ? '' : failure.message;
  });

  const show = (next: number, text: string): void =>
    batch(() => {
      page(next);
      search(text);
    });
  const refresh = (): void => {
    dismissed(archive.error());
    kept({});
    current.reload();
  };

  return html`
    <input
      data-testid="search"
      value=${search()}
      @input=${(event: Event) => show(1, (event.target as HTMLInputElement).value)}
    />
    <button data-testid="refresh" @click=${refresh}>refresh</button>
    <p data-testid="status">${status()}</p>
    <p data-testid="notice">${notice()}</p>
    <section data-testid="orders">
      ${when(
        shown(),
        html`
          ${when(rows().length === 0, html`<p>no orders</p>`)}
          <ul>
            ${repeat(
              rows(),
              (order) => html`
                <li>
                  <span data-testid="order">#${order.id} ${order.customer} ${amount(order.amount)}</span>
                  <button data-testid="archive" @click=${archive(order.id)}>archive</button>
                </li>
              `,
              { key: 'id' },
            )}
          </ul>
        `,
        when(failed(), html`<p>could not load orders: ${current.error()?.message}</p>`, html`<p>loading orders</p>`),
      )}
    </section>
    ${when(failed(), html`<button data-testid="retry" @click=${current.reload()}>retry</button>`)}
    <nav>
      <button data-testid="prev" disabled=${page() <= 1} @click=${show(page() - 1, search())}>prev</button>
      <span data-testid="pager">${shown() === undefined ? `Page ${page()}` : `Page ${page()} of ${pages()}`}</span>
      <button
        data-testid="next"
        disabled=${shown() === undefined || page() >= pages()}
        @click=${show(page() + 1, search())}
      >
        next
      </button>
    </nav>
    <p data-testid="count">${count()}</p>
  `;
});
