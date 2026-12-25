import { action, batch, computed, signal, untrack } from 'thane';
import { archiveOrder, fetchOrders, type OrderPage } from '../api.js';

/** an answer, and the number of the read that got it: a later read has a higher number */
type Kept = { seq: number; answer: OrderPage };

/** the page and search shown, one signal: a change of both asks the server once */
const shown = signal({ page: 1, search: '' });
export const search = computed(() => shown().search);
export const page = computed(() => shown().page);
export const notice = signal('');
const kept = signal<ReadonlyMap<string, Kept>>(new Map());
/** the orders whose archive is in the air or was accepted */
const hidden = signal<ReadonlySet<number>>(new Set());

let reads = 0;
/** answers to reads up to this number were dropped by a refresh */
let dropped = 0;

const keyOf = (n: number, text: string) => JSON.stringify([n, text]);

/** keeps an answer, also one that arrives after its page was left */
export const keep = action(async (key: string, seq: number, answer: OrderPage) => {
  const all = untrack(() => kept());
  if (seq > dropped && seq > (all.get(key)?.seq ?? 0)) kept(new Map(all).set(key, { seq, answer }));
});

/** the read of the page shown: asked again whenever the page or the search changes, and by reload() */
export const reading = computed(async () => {
  const n = page();
  const text = search();
  const seq = ++reads;
  // kept by the request itself: a read that a later one replaced does not resume here, and is still kept
  return fetchOrders(n, text).then((answer) => {
    keep(keyOf(n, text), seq, answer);
    return answer;
  });
});

export const answer = computed(() => kept().get(keyOf(page(), search()))?.answer);
export const rows = computed(() => (answer()?.rows ?? []).filter((order) => !hidden().has(order.id)));
const pages = computed(() => Math.max(1, Math.ceil((answer()?.total ?? 0) / 5)));
export const hasNext = computed(() => answer() !== undefined && page() < pages());
export const pager = computed(() => (answer() ? `Page ${page()} of ${pages()}` : `Page ${page()}`));
export const count = computed(() => {
  const total = answer()?.total;
  if (total === undefined) return '';
  return total === 1 ? '1 order' : `${total} orders`;
});
export const failure = computed(() => (reading.loading() ? undefined : reading.error()));
export const status = computed(() => {
  const loading = reading.loading();
  const error = failure();
  if (!answer()) return '';
  if (error) return `could not refresh: ${error.message}`;
  return loading ? 'refreshing' : '';
});

export const type = (text: string) => {
  if (text !== search()) shown({ page: 1, search: text });
};

export const go = (step: number) => shown({ search: search(), page: page() + step });

export const refresh = () => {
  dropped = reads;
  batch(() => {
    kept(new Map());
    notice('');
  });
  reading.reload();
};

const hide = (id: number) => hidden(new Set(hidden()).add(id));
const unhide = (id: number) => {
  const next = new Set(hidden());
  next.delete(id);
  hidden(next);
};

export const archive = action(async (id: number) => {
  batch(() => {
    notice('');
    hide(id);
  });
  try {
    await archiveOrder(id);
  } catch (error) {
    batch(() => {
      unhide(id);
      notice(`could not archive #${id}: ${(error as Error).message}`);
    });
    return;
  }
  reading.reload();
});
