import { action, computed, signal } from 'thane';
import { archiveOrder, fetchOrders } from '../api.js';

type OrderPage = { rows: { id: number; customer: string; amount: number }[]; total: number };

export const search = signal('');
export const page = signal(1);
export const notice = signal('');
const cache = signal<Record<string, OrderPage>>({});
const errors = signal<Record<string, { message: string }>>({});
const pending = signal<Record<string, boolean>>({});
const archived = signal<number[]>([]);

let epoch = 0;
let counter = 0;
const latest: Record<string, number> = {};

export const key = computed(() => `${page()}|${search()}`);
export const entry = computed(() => cache()[key()]);
export const rows = computed(() => (entry()?.rows ?? []).filter((order) => !archived().includes(order.id)));
export const failure = computed(() => errors()[key()]);
export const busy = computed(() => pending()[key()] === true);
export const pages = computed(() => Math.max(1, Math.ceil((entry()?.total ?? 0) / 5)));
export const total = computed(() => entry()?.total ?? 0);

const read = action(async (p: number, s: string) => {
  const k = `${p}|${s}`;
  const mine = ++counter;
  const myEpoch = epoch;
  latest[k] = mine;
  pending({ ...pending(), [k]: true });
  const { [k]: _gone, ...rest } = errors();
  errors(rest);
  try {
    const answer = await fetchOrders(p, s);
    if (myEpoch !== epoch || latest[k] !== mine) return;
    cache({ ...cache(), [k]: answer });
    pending({ ...pending(), [k]: false });
  } catch (error) {
    if (myEpoch !== epoch || latest[k] !== mine) return;
    errors({ ...errors(), [k]: { message: (error as Error).message } });
    pending({ ...pending(), [k]: false });
  }
});

export const load = () => {
  read(page(), search());
};
export const setSearch = (text: string) => {
  search(text);
  page(1);
  load();
};
export const go = (n: number) => {
  page(n);
  load();
};
export const refresh = () => {
  epoch++;
  cache({});
  errors({});
  pending({});
  for (const k of Object.keys(latest)) delete latest[k];
  notice('');
  load();
};
export const archive = action(async (id: number) => {
  archived([...archived(), id]);
  notice('');
  try {
    await archiveOrder(id);
    load();
  } catch (error) {
    archived(archived().filter((other) => other !== id));
    notice(`could not archive #${id}: ${(error as Error).message}`);
  }
});
