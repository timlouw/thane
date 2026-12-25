import { action, computed, linked, signal } from 'thane';
import { archiveOrder, fetchOrders, type OrderPage } from '../api.js';

const PAGE_SIZE = 5;

// The search as typed. Every change shows page 1 of the orders that match it.
export const search = signal('');
// The page shown. prev and next write it; a change of the search sets it back to 1.
export const page = linked(() => {
  search();
  return 1;
});

// Bumped to read the page shown again (retry, refresh, and an archive that the server accepted).
const again = signal(0);

const keyOf = (n: number, s: string) => JSON.stringify([n, s]);
const key = computed(() => keyOf(page(), search()));

// The kept answers, by page and search. Ids archived (in the air or accepted) never show again.
const kept = signal<Record<string, OrderPage | undefined>>({});
const archived = signal<number[]>([]);
export const notice = signal('');

// The newest read started for each page and search. Only its answer is kept.
const newest: Record<string, number> = {};
let started = 0;

export const remember = action(async (k: string, data: OrderPage) => {
  kept({ ...kept(), [k]: data });
});

// Reads the page shown whenever the page, the search or `again` changes. A failed read throws: reading.error()
// is the failure of the read of the page shown, since the latest read is always the one of the page shown.
export const reading = computed(async () => {
  const n = page();
  const s = search();
  again();
  const k = keyOf(n, s);
  const mine = ++started;
  newest[k] = mine;
  const data = await fetchOrders(n, s);
  if (newest[k] === mine) remember(k, data);
});

// The answer for the page shown, if one is kept.
export const answer = computed(() => kept()[key()]);
export const rows = computed(() => (answer()?.rows ?? []).filter((order) => !archived().includes(order.id)));
export const pages = computed(() => {
  const a = answer();
  return a ? Math.max(1, Math.ceil(a.total / PAGE_SIZE)) : 1;
});

export const pagerText = computed(() => {
  const a = answer();
  return a ? `Page ${page()} of ${pages()}` : `Page ${page()}`;
});

export const countText = computed(() => {
  const a = answer();
  if (!a) return '';
  return `${a.total} ${a.total === 1 ? 'order' : 'orders'}`;
});

// Each of these reads `reading.loading()` first, so the read of the page shown always runs.
export const failure = computed(() => {
  const loading = reading.loading();
  const error = reading.error();
  return error && !loading ? error.message : undefined;
});

export const retryShown = computed(() => failure() !== undefined);

export const status = computed(() => {
  const loading = reading.loading();
  if (!answer()) return '';
  if (loading) return 'refreshing';
  const error = failure();
  return error !== undefined ? `could not refresh: ${error}` : '';
});

export const message = computed(() => {
  const loading = reading.loading();
  if (answer()) return rows().length === 0 ? 'no orders' : '';
  const error = failure();
  if (error !== undefined && !loading) return `could not load orders: ${error}`;
  return 'loading orders';
});

export const retry = () => again(again() + 1);

export const refresh = () => {
  kept({});
  notice('');
  again(again() + 1);
};

export const archive = action(async (id: number) => {
  notice('');
  archived([...archived(), id]);
  try {
    await archiveOrder(id);
    again(again() + 1);
  } catch (error) {
    archived(archived().filter((archivedId) => archivedId !== id));
    notice(`could not archive #${id}: ${error instanceof Error ? error.message : String(error)}`);
  }
});
