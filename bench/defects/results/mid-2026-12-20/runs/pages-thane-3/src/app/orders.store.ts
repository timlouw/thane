import { computed, effect, signal, untrack } from 'thane';
import type { AsyncComputed } from 'thane';
import { archiveOrder, fetchOrders } from '../api.js';
import type { OrderPage } from '../api.js';

type Read = AsyncComputed<OrderPage>;

export const search = signal('');
export const page = signal(1);
const entries = signal<Map<string, Read>>(new Map());
const jobs = signal<Map<number, AsyncComputed<{ id: number }>>>(new Map());
export const notice = signal('');

const keyOf = (n: number, text: string): string => `${n}\u0000${text}`;

const open = (n: number, text: string): void => {
  const key = keyOf(n, text);
  const found = entries().get(key);
  if (found) {
    found.reload();
    return;
  }
  const next = new Map(entries());
  next.set(
    key,
    computed(async (signal) => {
      void signal;
      return fetchOrders(n, text);
    }),
  );
  entries(next);
};

export const start = (): void => open(1, '');

const current = computed(() => entries().get(keyOf(page(), search())));
export const answer = computed(() => current()?.());
export const loading = computed(() => current()?.loading() ?? false);
export const readError = computed(() => current()?.error()?.message);
export const failed = computed(() => readError() !== undefined);

const hidden = computed(() => {
  const ids = new Set<number>();
  for (const [id, job] of jobs()) {
    if (job.error() === undefined) ids.add(id);
  }
  return ids;
});
export const rows = computed(() => (answer()?.rows ?? []).filter((order) => !hidden().has(order.id)));
export const pages = computed(() => Math.max(1, Math.ceil((answer()?.total ?? 0) / 5)));

export const go = (n: number): void => {
  page(n);
  open(n, search());
};
export const setSearch = (text: string): void => {
  search(text);
  page(1);
  open(1, text);
};
export const retry = (): void => current()?.reload();
export const refresh = (): void => {
  for (const read of entries().values()) read.dispose();
  entries(new Map());
  notice('');
  open(page(), search());
};

export const archive = (id: number): void => {
  notice('');
  const next = new Map(jobs());
  next.set(
    id,
    computed(async () => archiveOrder(id)),
  );
  jobs(next);
};

const accepted = new Set<number>();
const reported = new Set<AsyncComputed<{ id: number }>>();
effect(() => {
  for (const [id, job] of jobs()) {
    if (job() !== undefined && !accepted.has(id)) {
      accepted.add(id);
      untrack(() => current()?.reload());
    }
    const error = job.error();
    if (error && !reported.has(job)) {
      reported.add(job);
      notice(`could not archive #${id}: ${error.message}`);
    }
  }
});
