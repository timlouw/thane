import { action, computed, signal } from 'thane';
import { archiveOrder, fetchOrders } from '../api.js';
import type { OrderPage } from '../api.js';

export const page = signal(1);
export const search = signal('');
export const notice = signal('');

const answers = signal<Record<string, OrderPage>>({});
const errors = signal<Record<string, string>>({});
const pending = signal<Record<string, boolean>>({});
const archived = signal<number[]>([]);

const latest = new Map<string, number>();
let seq = 0;
let epoch = 0;

const keyOf = (p: number, s: string): string => JSON.stringify([p, s]);
const key = computed(() => keyOf(page(), search()));

export const current = computed(() => answers()[key()] ?? null);
export const failure = computed(() => errors()[key()] ?? null);
export const failed = computed(() => errors()[key()] !== undefined);
export const reading = computed(() => pending()[key()] === true);
export const rows = computed(() => (current()?.rows ?? []).filter((order) => !archived().includes(order.id)));
export const pages = computed(() => Math.max(1, Math.ceil((current()?.total ?? 0) / 5)));
export const hasNext = computed(() => current() !== null && page() < pages());
export const pagerText = computed(() => (current() === null ? `Page ${page()}` : `Page ${page()} of ${pages()}`));
export const countText = computed(() => {
  const answer = current();
  if (answer === null) return '';
  return answer.total === 1 ? '1 order' : `${answer.total} orders`;
});
export const statusText = computed(() => {
  if (current() === null) return '';
  if (reading()) return 'refreshing';
  const message = failure();
  return message === null ? '' : `could not refresh: ${message}`;
});

const read = action(async (p: number, s: string) => {
  const k = keyOf(p, s);
  const id = ++seq;
  const era = epoch;
  latest.set(k, id);
  pending({ ...pending(), [k]: true });
  const { [k]: _gone, ...rest } = errors();
  errors(rest);
  try {
    const result = await fetchOrders(p, s);
    if (latest.get(k) !== id || era !== epoch) return;
    answers({ ...answers(), [k]: result });
    const { [k]: _a, ...others } = pending();
    pending(others);
  } catch (e) {
    if (latest.get(k) !== id || era !== epoch) return;
    errors({ ...errors(), [k]: e instanceof Error ? e.message : String(e) });
    const { [k]: _b, ...others } = pending();
    pending(others);
  }
});

export const load = (): void => {
  read(page(), search());
};
export const goTo = (p: number): void => {
  page(p);
  load();
};
export const setSearch = (text: string): void => {
  search(text);
  page(1);
  load();
};
export const refresh = (): void => {
  epoch += 1;
  latest.clear();
  answers({});
  errors({});
  pending({});
  notice('');
  load();
};

export const archive = action(async (id: number) => {
  notice('');
  archived([...archived(), id]);
  try {
    await archiveOrder(id);
  } catch (e) {
    archived(archived().filter((x) => x !== id));
    notice(`could not archive #${id}: ${e instanceof Error ? e.message : String(e)}`);
    return;
  }
  read(page(), search());
});
