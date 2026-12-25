import { action, batch, computed, signal } from 'thane';
import { archiveOrder, fetchOrders, type OrderPage } from '../api.js';

type Kept = { answer: OrderPage; asked: number };

/** the page and search shown: one signal, so that a change of both is one read */
const shown = signal({ page: 1, search: '' });
export const search = computed(() => shown().search);
export const page = computed(() => shown().page);
export const show = (wanted: number) => shown({ page: wanted, search: search() });
export const notice = signal('');
/** orders whose archive is in the air or was accepted */
const archived = signal<readonly number[]>([]);
/** the latest answer of each page and search: a plain cache, which refresh replaces */
const kept = { answers: new Map<string, Kept>() };
/** counts the refreshes, so that the page is read, and shown, again */
const refreshes = signal(0);
const asks = { count: 0 };

const keyOf = (wanted: number, text: string) => JSON.stringify([wanted, text]);

/** reads the page shown; the answer itself goes into the cache */
export const reading = computed(async () => {
  const wanted = page();
  const text = search();
  refreshes();
  const cache = kept.answers;
  const key = keyOf(wanted, text);
  const asked = ++asks.count;
  // kept on the request itself: an answer for a page already left is kept too
  await fetchOrders(wanted, text).then((answer) => {
    if (asked > (cache.get(key)?.asked ?? 0)) cache.set(key, { answer, asked });
  });
  return asked;
});

/** what the page shows */
export const view = computed(() => {
  reading(); // a new value: an answer is in the cache
  const loading = reading.loading();
  const failure = loading ? '' : (reading.error()?.message ?? '');
  refreshes();
  const answer = kept.answers.get(keyOf(page(), search()))?.answer;
  const hidden = archived();
  const rows = answer?.rows.filter((order) => !hidden.includes(order.id)) ?? [];
  const pages = answer ? Math.max(1, Math.ceil(answer.total / 5)) : 0;
  return { loading, failure, answer, rows, pages };
});

export const type = (text: string) => {
  if (text !== search()) shown({ page: 1, search: text });
};

export const refresh = () =>
  batch(() => {
    notice('');
    kept.answers = new Map();
    refreshes(refreshes() + 1);
  });

export const archive = action(async (id: number) => {
  batch(() => {
    notice('');
    archived([...archived(), id]);
  });
  try {
    await archiveOrder(id);
  } catch (error) {
    batch(() => {
      archived(archived().filter((other) => other !== id));
      notice(`could not archive #${id}: ${(error as Error).message}`);
    });
    return;
  }
  reading.reload();
});
