import { action, batch, computed, signal, untrack } from 'thane';
import { archiveOrder, fetchOrders, type OrderPage } from '../api.js';

export const search = signal('');
export const page = signal(1);
const reads = signal(0); // bumped to read the page shown again
const drops = signal(0); // bumped when refresh drops every kept answer

const keyOf = (n: number, text: string) => JSON.stringify([n, text]);
const key = computed(() => keyOf(page(), search()));

// The latest answer for each page and search, with the number of the request that brought it
const kept = new Map<string, { asked: number; data: OrderPage }>();
let requests = 0;

// The read of the page shown; it fails as the request does
const latest = computed(async () => {
  reads();
  const epoch = drops();
  const n = page();
  const text = search();
  const id = keyOf(n, text);
  const asked = ++requests;
  // Kept here, not after the await: an answer for a page already left is kept as well
  const request = fetchOrders(n, text).then((data) => {
    if (epoch === untrack(() => drops()) && asked > (kept.get(id)?.asked ?? 0)) kept.set(id, { asked, data });
  });
  await request;
  return asked;
});

/** the kept answer for the page shown */
export const answer = computed(() => {
  drops();
  latest();
  latest.loading();
  return kept.get(key())?.data;
});
export const reading = computed(() => latest.loading());
/** why the latest read of the page shown failed */
export const failure = computed(() => (latest.loading() ? undefined : latest.error()?.message));

/** orders whose archive is in the air or was accepted */
const archived = signal<ReadonlySet<number>>(new Set<number>());
export const rows = computed(() => (answer()?.rows ?? []).filter((order) => !archived().has(order.id)));
export const pages = computed(() => Math.max(1, Math.ceil((answer()?.total ?? 0) / 5)));
export const notice = signal('');

export const type = (text: string) => {
  batch(() => {
    search(text);
    page(1);
  });
};
export const show = (n: number) => {
  page(n);
};
export const retry = () => {
  reads(reads() + 1);
};
export const refresh = () => {
  kept.clear();
  batch(() => {
    notice('');
    drops(drops() + 1);
  });
};

export const archive = action(async (id: number) => {
  batch(() => {
    notice('');
    archived(new Set([...archived(), id]));
  });
  try {
    await archiveOrder(id);
  } catch (error) {
    batch(() => {
      archived(new Set([...archived()].filter((other) => other !== id)));
      notice(`could not archive #${id}: ${(error as Error).message}`);
    });
    return;
  }
  reads(reads() + 1);
});
