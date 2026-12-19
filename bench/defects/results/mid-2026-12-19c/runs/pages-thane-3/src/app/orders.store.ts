import { action, batch, computed, signal } from 'thane';
import { archiveOrder, fetchOrders } from '../api.js';
import type { OrderPage } from '../api.js';

export const search = signal('');
export const page = signal(1);
const cache = signal<Record<string, OrderPage>>({});
const failures = signal<Record<string, string>>({});
const inflight = signal<Record<string, number>>({});
const archived = signal<number[]>([]);
export const notice = signal('');

let epoch = 0;
let requestSeq = 0;
const latestRequest: Record<string, number> = {};
const applied: Record<string, number> = {};

const keyOf = (p: number, s: string) => `${p}\u0000${s}`;
const currentKey = computed(() => keyOf(page(), search()));

export const answer = computed(() => cache()[currentKey()]);
export const failure = computed(() => failures()[currentKey()]);
export const loading = computed(() => (inflight()[currentKey()] ?? 0) > 0);
export const rows = computed(() => {
  const a = answer();
  return a ? a.rows.filter((row) => !archived().includes(row.id)) : [];
});
export const pages = computed(() => {
  const a = answer();
  return a ? Math.max(1, Math.ceil(a.total / 5)) : 1;
});
export const message = computed(() => {
  if (answer()) return rows().length === 0 ? 'no orders' : '';
  if (failure() !== undefined && !loading()) return `could not load orders: ${failure()}`;
  return 'loading orders';
});
export const status = computed(() => {
  if (!answer()) return '';
  if (loading()) return 'refreshing';
  const f = failure();
  return f !== undefined ? `could not refresh: ${f}` : '';
});

const load = action(async (p: number, s: string) => {
  const key = keyOf(p, s);
  const mine = ++requestSeq;
  const myEpoch = epoch;
  latestRequest[key] = mine;
  const bump = (d: number) => inflight({ ...inflight(), [key]: (inflight()[key] ?? 0) + d });
  batch(() => {
    bump(1);
    const { [key]: _gone, ...rest } = failures();
    failures(rest);
  });
  try {
    const result = await fetchOrders(p, s);
    batch(() => {
      if (myEpoch === epoch) {
        if (mine > (applied[key] ?? 0)) {
          applied[key] = mine;
          cache({ ...cache(), [key]: result });
        }
        if (latestRequest[key] === mine) {
          const { [key]: _gone, ...rest } = failures();
          failures(rest);
        }
      }
      bump(-1);
    });
  } catch (e) {
    batch(() => {
      if (myEpoch === epoch && latestRequest[key] === mine) {
        failures({ ...failures(), [key]: e instanceof Error ? e.message : String(e) });
      }
      bump(-1);
    });
  }
});

export const read = () => {
  void load(page(), search());
};
export const setSearch = (text: string) => {
  batch(() => {
    search(text);
    page(1);
  });
  read();
};
export const goTo = (p: number) => {
  page(p);
  read();
};
export const refresh = () => {
  epoch++;
  batch(() => {
    cache({});
    failures({});
    inflight({});
    notice('');
  });
  read();
};

export const archive = action(async (id: number) => {
  notice('');
  archived([...archived(), id]);
  try {
    await archiveOrder(id);
  } catch (e) {
    batch(() => {
      archived(archived().filter((x) => x !== id));
      notice(`could not archive #${id}: ${e instanceof Error ? e.message : String(e)}`);
    });
    return;
  }
  read();
});
