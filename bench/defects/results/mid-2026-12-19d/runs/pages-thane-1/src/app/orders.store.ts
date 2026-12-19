import { action, batch, computed, effect, signal, untrack } from 'thane';
import { archiveOrder, fetchOrders } from '../api.js';
import type { Order, OrderPage } from '../api.js';

export const search = signal('');
export const page = signal(1);
export const notice = signal('');

const cache = signal<Record<string, OrderPage>>({});
const failures = signal<Record<string, string>>({});
const pending = signal<Record<string, number>>({});
const archived = signal<number[]>([]);

const tickets: Record<string, number> = {};
let generation = 0;
let counter = 0;

const keyOf = (n: number, text: string) => `${n}\u0000${text}`;
const without = <T>(record: Record<string, T>, key: string): Record<string, T> => {
  const next = { ...record };
  delete next[key];
  return next;
};
const toError = (error: unknown): Error => (error instanceof Error ? error : new Error(String(error)));

export const load = action(async (n: number, text: string) => {
  const key = keyOf(n, text);
  const ticket = ++counter;
  const gen = generation;
  tickets[key] = ticket;
  batch(() => {
    pending({ ...pending(), [key]: ticket });
    failures(without(failures(), key));
  });
  let result: OrderPage | Error;
  try {
    result = await fetchOrders(n, text);
  } catch (error) {
    result = toError(error);
  }
  if (gen !== generation || tickets[key] !== ticket) return;
  batch(() => {
    pending(without(pending(), key));
    if (result instanceof Error) {
      failures({ ...failures(), [key]: result.message });
    } else {
      cache({ ...cache(), [key]: result });
      failures(without(failures(), key));
    }
  });
});

effect(() => {
  const n = page();
  const text = search();
  untrack(() => {
    load(n, text);
  });
});

const currentKey = computed(() => keyOf(page(), search()));
const entry = computed(() => cache()[currentKey()]);
const loading = computed(() => pending()[currentKey()] !== undefined);
const failure = computed(() => failures()[currentKey()]);

export const rows = computed((): Order[] => {
  const answer = entry();
  return answer ? answer.rows.filter((order) => !archived().includes(order.id)) : [];
});
export const hasAnswer = computed(() => entry() !== undefined);
export const total = computed(() => entry()?.total ?? 0);
export const pages = computed(() => Math.max(1, Math.ceil(total() / 5)));
export const showLoading = computed(() => !hasAnswer() && failure() === undefined);
export const loadError = computed(() => (!hasAnswer() ? failure() : undefined));
export const status = computed(() => {
  if (!hasAnswer()) return '';
  if (loading()) return 'refreshing';
  const message = failure();
  return message === undefined ? '' : `could not refresh: ${message}`;
});
export const canRetry = computed(() => failure() !== undefined && !loading());
export const canNext = computed(() => hasAnswer() && page() < pages());
export const pagerText = computed(() => (hasAnswer() ? `Page ${page()} of ${pages()}` : `Page ${page()}`));
export const countText = computed(() => (hasAnswer() ? `${total()} ${total() === 1 ? 'order' : 'orders'}` : ''));

export const setSearch = (text: string) =>
  batch(() => {
    search(text);
    page(1);
  });
export const prev = () => page(Math.max(1, page() - 1));
export const next = () => page(page() + 1);
export const retry = () => {
  load(page(), search());
};
export const refresh = () => {
  batch(() => {
    generation++;
    cache({});
    failures({});
    pending({});
    notice('');
  });
  load(page(), search());
};

export const archive = action(async (id: number) => {
  batch(() => {
    notice('');
    archived([...archived(), id]);
  });
  try {
    await archiveOrder(id);
  } catch (error) {
    batch(() => {
      archived(archived().filter((item) => item !== id));
      notice(`could not archive #${id}: ${toError(error).message}`);
    });
    return;
  }
  load(page(), search());
});
