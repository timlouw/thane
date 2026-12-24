import { action, batch, computed, signal } from 'thane';
import { archiveOrder, fetchOrders, type OrderPage } from '../api.js';

export const page = signal(1);
export const search = signal('');
export const notice = signal('');
// changes at every refresh, which drops every kept answer
const epoch = signal(0);
// archives in the air or accepted
const hidden = signal<ReadonlySet<number>>(new Set());

// the latest answer for each page and search; not a signal: it is read again whenever a read changes
const kept = new Map<string, { asked: number; answer: OrderPage }>();
let requests = 0;
let drops = 0;

const keyOf = (at: number, text: string) => JSON.stringify([at, text]);

// keeps the answer even when the page has been left before it arrives
const request = (at: number, text: string) => {
  const key = keyOf(at, text);
  const asked = ++requests;
  const since = drops;
  const answer = fetchOrders(at, text);
  answer.then(
    (value) => {
      if (since === drops && asked > (kept.get(key)?.asked ?? 0)) kept.set(key, { asked, answer: value });
    },
    () => {}, // the failure shows through `latest`
  );
  return answer;
};

// the latest read of the page shown
export const latest = computed(async () => {
  epoch();
  return await request(page(), search());
});

// the kept answer of the page shown, without the archived orders
export const shown = computed(() => {
  latest();
  latest.loading();
  latest.error();
  epoch();
  const answer = kept.get(keyOf(page(), search()))?.answer;
  if (!answer) return undefined;
  return { rows: answer.rows.filter((order) => !hidden().has(order.id)), total: answer.total };
});

export const pages = computed(() => Math.max(1, Math.ceil((shown()?.total ?? 0) / 5)));

export const searchFor = (text: string) =>
  batch(() => {
    search(text);
    page(1);
  });

export const refresh = () => {
  drops += 1;
  kept.clear();
  batch(() => {
    notice('');
    epoch(epoch() + 1);
  });
};

export const archive = action(async (id: number) => {
  batch(() => {
    notice('');
    hidden(new Set([...hidden(), id]));
  });
  try {
    await archiveOrder(id);
  } catch (error) {
    batch(() => {
      hidden(new Set([...hidden()].filter((other) => other !== id)));
      notice(`could not archive #${id}: ${(error as Error).message}`);
    });
    return;
  }
  latest.reload();
});
