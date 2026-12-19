import { action, computed, signal } from 'thane';
import { archiveOrder, fetchOrders } from '../api.js';
import type { Order, OrderPage } from '../api.js';

export const page = signal(1);
export const search = signal('');
const cache = signal<Record<string, OrderPage>>({});
const pending = signal<Record<string, number>>({});
const failures = signal<Record<string, string>>({});
const hidden = signal<number[]>([]);
export const notice = signal('');

let seq = 0;
let epoch = 0;
const keyOf = (p: number, s: string): string => `${p}\u0000${s}`;
const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const read = action(async (p: number, s: string) => {
  const key = keyOf(p, s);
  const mine = ++seq;
  const myEpoch = epoch;
  pending({ ...pending(), [key]: mine });
  const { [key]: _gone, ...rest } = failures();
  failures(rest);
  try {
    const answer = await fetchOrders(p, s);
    if (myEpoch === epoch && pending()[key] === mine) {
      cache({ ...cache(), [key]: answer });
      const { [key]: _done, ...others } = pending();
      pending(others);
    }
  } catch (e) {
    if (myEpoch === epoch && pending()[key] === mine) {
      failures({ ...failures(), [key]: message(e) });
      const { [key]: _done, ...others } = pending();
      pending(others);
    }
  }
});

export const load = (): void => {
  void read(page(), search());
};
export const setSearch = (text: string): void => {
  search(text);
  page(1);
  load();
};
export const go = (delta: number): void => {
  page(Math.max(1, page() + delta));
  load();
};
export const refresh = (): void => {
  epoch++;
  cache({});
  pending({});
  failures({});
  notice('');
  load();
};

export const archive = action(async (id: number) => {
  notice('');
  hidden([...hidden(), id]);
  try {
    await archiveOrder(id);
    load();
  } catch (e) {
    hidden(hidden().filter((h) => h !== id));
    notice(`could not archive #${id}: ${message(e)}`);
  }
});

const key = computed(() => keyOf(page(), search()));
const entry = computed<OrderPage | undefined>(() => cache()[key()]);
const loading = computed(() => pending()[key()] !== undefined);
const failure = computed<string | undefined>(() => failures()[key()]);

export const rows = computed<Order[]>(() => (entry()?.rows ?? []).filter((o) => !hidden().includes(o.id)));
export const view = computed<'rows' | 'loading' | 'error'>(() => (entry() ? 'rows' : failure() !== undefined ? 'error' : 'loading'));
export const loadError = computed(() => `could not load orders: ${failure() ?? ''}`);
export const status = computed(() =>
  !entry() ? '' : loading() ? 'refreshing' : failure() !== undefined ? `could not refresh: ${failure()}` : '',
);
export const showRetry = computed(() => failure() !== undefined);
const pages = computed(() => Math.max(1, Math.ceil((entry()?.total ?? 0) / 5)));
export const pager = computed(() => (entry() ? `Page ${page()} of ${pages()}` : `Page ${page()}`));
export const count = computed(() => {
  const e = entry();
  return e ? `${e.total} ${e.total === 1 ? 'order' : 'orders'}` : '';
});
export const nextOff = computed(() => !entry() || page() >= pages());
export const prevOff = computed(() => page() <= 1);
