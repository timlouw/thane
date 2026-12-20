import { action, computed, defineComponent, html, repeat, signal, when } from 'thane';
import { archiveOrder, fetchOrders } from '../api.js';

type Order = { id: number; customer: string; amount: number };
type Answer = { rows: Order[]; total: number };

const money = (amount: number) => `R${amount.toFixed(2)}`;
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
const empty = html`<li>no orders</li>`;

export const App = defineComponent(() => {
  const search = signal('');
  const page = signal(1);
  const cache = signal<Record<string, Answer>>({});
  const failures = signal<Record<string, string>>({});
  const reading = signal<Record<string, boolean>>({});
  const archived = signal<number[]>([]);
  const notice = signal('');

  let counter = 0;
  let latest: Record<string, number> = {};

  const keyOf = (p: number, s: string) => `${p}|${s}`;
  const key = computed(() => keyOf(page(), search()));
  const answer = computed(() => cache()[key()]);
  const hasAnswer = computed(() => answer() !== undefined);
  const failure = computed(() => failures()[key()]);
  const hasFailure = computed(() => failure() !== undefined);
  const isReading = computed(() => reading()[key()] === true);
  const visible = computed(() => (answer()?.rows ?? []).filter((order) => !archived().includes(order.id)));
  const pages = computed(() => Math.max(1, Math.ceil((answer()?.total ?? 0) / 5)));
  const pager = computed(() => (hasAnswer() ? `Page ${page()} of ${pages()}` : `Page ${page()}`));
  const count = computed(() => {
    const total = answer()?.total;
    return total === undefined ? '' : total === 1 ? '1 order' : `${total} orders`;
  });
  const status = computed(() => {
    if (!hasAnswer()) return '';
    if (hasFailure()) return `could not refresh: ${failure()}`;
    return isReading() ? 'refreshing' : '';
  });
  const placeholder = computed(() => (hasFailure() ? `could not load orders: ${failure()}` : 'loading orders'));
  const canNext = computed(() => hasAnswer() && page() < pages());

  const load = action(async (p: number, s: string) => {
    const k = keyOf(p, s);
    const mine = ++counter;
    latest[k] = mine;
    reading({ ...reading(), [k]: true });
    const { [k]: _gone, ...rest } = failures();
    failures(rest);
    try {
      const result = await fetchOrders(p, s);
      if (latest[k] !== mine) return;
      cache({ ...cache(), [k]: result });
      reading({ ...reading(), [k]: false });
    } catch (error) {
      if (latest[k] !== mine) return;
      failures({ ...failures(), [k]: messageOf(error) });
      reading({ ...reading(), [k]: false });
    }
  });

  const show = (p: number, s: string) => {
    page(p);
    search(s);
    load(p, s);
  };
  const onSearch = (e: Event) => show(1, (e.currentTarget as HTMLInputElement).value);
  const prev = () => show(page() - 1, search());
  const next = () => show(page() + 1, search());
  const retry = () => load(page(), search());
  const refresh = () => {
    latest = {};
    cache({});
    failures({});
    reading({});
    notice('');
    load(page(), search());
  };

  const archive = action(async (id: number) => {
    notice('');
    archived([...archived(), id]);
    try {
      await archiveOrder(id);
    } catch (error) {
      archived(archived().filter((other) => other !== id));
      notice(`could not archive #${id}: ${messageOf(error)}`);
      return;
    }
    load(page(), search());
  });

  return {
    template: html`
      <input data-testid="search" value=${search()} @input=${onSearch} />
      <button data-testid="refresh" @click=${refresh}>Refresh</button>
      <p data-testid="status">${status()}</p>
      <p data-testid="notice">${notice()}</p>
      <div data-testid="orders">
        ${when(
          hasAnswer(),
          html`
            <ul>
              ${repeat(
                visible(),
                (order) => html`
                  <li>
                    <span data-testid="order">#${order.id} ${order.customer} ${money(order.amount)}</span>
                    <button data-testid="archive" @click=${archive(order.id)}>Archive</button>
                  </li>
                `,
                { key: 'id', empty },
              )}
            </ul>
          `,
          html`<p>${placeholder()}</p>`,
        )}
      </div>
      ${when(hasFailure(), html`<button data-testid="retry" @click=${retry}>Retry</button>`)}
      <div>
        <button data-testid="prev" disabled=${page() === 1} @click=${prev}>Prev</button>
        <span data-testid="pager">${pager()}</span>
        <button data-testid="next" disabled=${!canNext()} @click=${next}>Next</button>
        <span data-testid="count">${count()}</span>
      </div>
    `,
    onMount: () => {
      load(1, '');
    },
  };
});
