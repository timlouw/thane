import { action, computed, signal, type AsyncComputed } from 'thane';
import { archiveOrder, fetchOrders, type Order, type OrderPage } from '../api.js';

const PAGE_SIZE = 5;

type Shown = { page: number; search: string; entry: AsyncComputed<OrderPage> };

// One computed per page and search. It keeps its answer while it is read again, and reload() reads it again:
// a run that is overtaken is dropped, so the newest answer for the page and search is the one kept.
const entries = new Map<string, AsyncComputed<OrderPage>>();
const entryOf = (page: number, search: string): AsyncComputed<OrderPage> => {
  const key = `${search}\n${page}`;
  let entry = entries.get(key);
  if (entry === undefined) {
    entry = computed(async () => fetchOrders(page, search));
    entries.set(key, entry);
  }
  return entry;
};

// The page and search shown, with the read that answers them
export const view = signal<Shown>({ page: 1, search: '', entry: entryOf(1, '') });
// Orders archived, or being archived: they never show again
export const hidden = signal<number[]>([]);
export const notice = signal('');

// Shows a page: it is read again at once, and a kept answer for it shows meanwhile
export const show = (page: number, search: string): void => {
  const entry = entryOf(page, search);
  entry.reload(); // before the view moves, so that the read starts once
  view({ page, search, entry });
};

export const refresh = (): void => {
  const { page, search } = view();
  entries.clear();
  notice('');
  show(page, search);
};

export const retry = (): void => {
  view().entry.reload();
};

export const answer = computed(() => view().entry());
export const rows = computed(() => (answer()?.rows ?? []).filter((order) => !hidden().includes(order.id)));
export const atFirst = computed(() => view().page === 1);
export const canNext = computed(() => {
  const shown = answer();
  return shown !== undefined && view().page < Math.max(1, Math.ceil(shown.total / PAGE_SIZE));
});
export const pager = computed(() => {
  const shown = answer();
  const { page } = view();
  return shown === undefined ? `Page ${page}` : `Page ${page} of ${Math.max(1, Math.ceil(shown.total / PAGE_SIZE))}`;
});
export const count = computed(() => {
  const shown = answer();
  return shown === undefined ? '' : `${shown.total} ${shown.total === 1 ? 'order' : 'orders'}`;
});
export const status = computed(() => {
  const { entry } = view();
  if (entry() === undefined) return '';
  if (entry.loading()) return 'refreshing';
  const error = entry.error();
  return error === undefined ? '' : `could not refresh: ${error.message}`;
});
export const message = computed(() => {
  const { entry } = view();
  if (entry() !== undefined) return rows().length === 0 ? 'no orders' : '';
  const error = entry.error();
  return error === undefined ? 'loading orders' : `could not load orders: ${error.message}`;
});
export const canRetry = computed(() => view().entry.error() !== undefined);

export const archive = action(async (order: Order) => {
  notice('');
  hidden([...hidden(), order.id]);
  try {
    await archiveOrder(order.id);
  } catch (error) {
    hidden(hidden().filter((id) => id !== order.id));
    notice(`could not archive #${order.id}: ${(error as Error).message}`);
    return;
  }
  view().entry.reload(); // the page shown now is read again
});
