import { action, batch, computed, defineComponent, html, repeat, signal, when } from 'thane';
import { archiveOrder, fetchOrders, type OrderPage } from '../api.js';

export const App = defineComponent(() => {
  // the page and search shown, in one signal so that a change of both asks once.
  // Every write is a new object, so writing it again reads the page again.
  const shown = signal({ page: 1, search: '' });
  // the ids whose archive is in the air or was accepted
  const hidden = signal<number[]>([]);
  const notice = signal('');

  // The latest answer of each page and search. Not a signal: it changes what shows only when
  // what is shown or the current read changes, and those are followed.
  const kept = new Map<string, { asked: number; data: OrderPage }>();
  let asked = 0;
  let dropped = 0; // reads asked up to this one are not kept
  const keyOf = (n: number, text: string) => `${n},${text}`;
  // keeps every answer, also one of a page that was left before it arrived
  const ask = (n: number, text: string) => {
    const mine = ++asked;
    return fetchOrders(n, text).then((data) => {
      const key = keyOf(n, text);
      if (mine > dropped && mine > (kept.get(key)?.asked ?? 0)) kept.set(key, { asked: mine, data });
      return data;
    });
  };

  const latest = computed(async () => {
    const { page, search } = shown();
    return { data: await ask(page, search) };
  });

  const answer = computed(() => {
    const { page, search } = shown();
    latest();
    latest.loading();
    latest.error();
    return kept.get(keyOf(page, search))?.data;
  });
  const failure = computed(() => (latest.loading() ? '' : (latest.error()?.message ?? '')));
  const rows = computed(() => (answer()?.rows ?? []).filter((order) => !hidden().includes(order.id)));
  const pages = computed(() => Math.max(1, Math.ceil((answer()?.total ?? 0) / 5)));
  const pager = computed(() => (answer() ? `Page ${shown().page} of ${pages()}` : `Page ${shown().page}`));
  const count = computed(() => {
    const total = answer()?.total;
    if (total === undefined) return '';
    return total === 1 ? '1 order' : `${total} orders`;
  });
  const status = computed(() => {
    if (!answer()) return '';
    if (failure()) return `could not refresh: ${failure()}`;
    return latest.loading() ? 'refreshing' : '';
  });

  const type = (text: string) => {
    if (text !== shown().search) shown({ page: 1, search: text });
  };
  const again = () => shown({ ...shown() });
  const move = (step: number) => shown({ ...shown(), page: shown().page + step });
  const refresh = () => {
    dropped = asked;
    kept.clear();
    batch(() => {
      notice('');
      again();
    });
  };
  const archive = action(async (id: number) => {
    notice('');
    hidden([...hidden(), id]);
    try {
      await archiveOrder(id);
      again();
    } catch (error) {
      hidden(hidden().filter((other) => other !== id));
      notice(`could not archive #${id}: ${(error as Error).message}`);
    }
  });

  return html`
    <input data-testid="search" value=${shown().search} @input=${(e) => type(e.currentTarget.value)} />
    <button data-testid="refresh" @click=${refresh}>refresh</button>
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
              { key: 'id', empty: html`<li>no orders</li>` },
            )}
          </ul>
        `,
        when(failure(), html`<p>could not load orders: ${failure()}</p>`, html`<p>loading orders</p>`),
      )}
    </div>
    <p data-testid="status">${status()}</p>
    ${when(failure(), html`<button data-testid="retry" @click=${again()}>retry</button>`)}
    <button data-testid="prev" disabled=${shown().page === 1} @click=${move(-1)}>prev</button>
    <span data-testid="pager">${pager()}</span>
    <button data-testid="next" disabled=${!answer() || shown().page >= pages()} @click=${move(1)}>next</button>
    <span data-testid="count">${count()}</span>
    <p data-testid="notice">${notice()}</p>
  `;
});
