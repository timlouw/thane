import { action, computed, effect, linked, signal, untrack } from 'thane';
import { archiveOrder, fetchOrders, type Order, type OrderPage } from '../api.js';

const PAGE_SIZE = 5;

const pagesOf = (total: number) => Math.max(1, Math.ceil(total / PAGE_SIZE));
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
const keyOf = (page: number, search: string) => JSON.stringify([page, search]);

export const search = signal('');
// Back to page 1 whenever the search changes; prev and next write it
export const page = linked(() => {
  search();
  return 1;
});

// Bumped to read the page shown again (retry, an archive accepted)
const reads = signal(0);
// Every answer kept, by page and search
const kept = signal<Record<string, OrderPage>>({});
const archived = signal<number[]>([]);
export const notice = signal('');

export const currentKey = computed(() => keyOf(page(), search()));

// A failed read, tagged with the page and search it was for
class ReadFailed extends Error {
  constructor(
    readonly key: string,
    message: string,
  ) {
    super(message);
  }
}

// The latest read of the page shown
const latest = computed(async () => {
  void reads();
  const n = page();
  const text = search();
  const key = keyOf(n, text);
  try {
    return { key, answer: await fetchOrders(n, text) };
  } catch (error) {
    throw new ReadFailed(key, messageOf(error));
  }
});

// Keeps every answer that arrives; a failed read keeps nothing
effect(() => {
  const result = latest();
  if (result) {
    const { key, answer } = result;
    kept({ ...untrack(() => kept()), [key]: answer });
  }
});

// The kept answer for the page and search shown
const view = computed((): OrderPage | undefined => kept()[currentKey()]);

// The read of the page shown has failed, and no read is in the air
const failure = computed(() => {
  const error = latest.error();
  return !latest.loading() && error instanceof ReadFailed && error.key === currentKey() ? error.message : undefined;
});

export const canRetry = computed(() => failure() !== undefined);
export const prevDisabled = computed(() => page() === 1);
export const nextDisabled = computed(() => {
  const answer = view();
  return !answer || page() >= pagesOf(answer.total);
});

export const rows = computed((): Order[] => (view()?.rows ?? []).filter((row) => !archived().includes(row.id)));

export const ordersText = computed(() => {
  if (view()) return rows().length === 0 ? 'no orders' : '';
  const error = failure();
  return error === undefined ? 'loading orders' : `could not load orders: ${error}`;
});

export const statusText = computed(() => {
  if (!view()) return '';
  if (latest.loading()) return 'refreshing';
  const error = failure();
  return error === undefined ? '' : `could not refresh: ${error}`;
});

export const pagerText = computed(() => {
  const answer = view();
  return answer ? `Page ${page()} of ${pagesOf(answer.total)}` : `Page ${page()}`;
});

export const countText = computed(() => {
  const answer = view();
  if (!answer) return '';
  return answer.total === 1 ? '1 order' : `${answer.total} orders`;
});

export const goPrev = () => page(page() - 1);
export const goNext = () => page(page() + 1);
export const retry = () => reads(reads() + 1);
export const refresh = () => {
  kept({});
  notice('');
  reads(reads() + 1);
};

export const archive = action(async (id: number) => {
  archived([...archived(), id]);
  notice('');
  try {
    await archiveOrder(id);
    reads(reads() + 1);
  } catch (error) {
    archived(archived().filter((other) => other !== id));
    notice(`could not archive #${id}: ${messageOf(error)}`);
  }
});
