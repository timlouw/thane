import { computed, signal } from 'thane';
import { archiveOrder, fetchOrders } from '../api.js';

type Answer = { rows: { id: number; customer: string; amount: number }[]; total: number };
type Entry = { answer?: Answer; error?: string; busy: boolean };

export const search = signal('');
export const page = signal(1);
export const notice = signal('');
const entries = signal<Record<string, Entry>>({});
const archived = signal<number[]>([]);

const keyOf = (n: number, text: string) => `${n}\u0000${text}`;
const seqs: Record<string, number> = {};
let epoch = 0;
let counter = 0;

const current = computed(() => entries()[keyOf(page(), search())]);

export const answer = computed(() => current()?.answer);
export const rows = computed(() => {
  const a = answer();
  return a ? a.rows.filter((r) => !archived().includes(r.id)) : [];
});
export const total = computed(() => answer()?.total ?? 0);
export const pages = computed(() => Math.max(1, Math.ceil(total() / 5)));
export const failedLoad = computed(() => {
  const e = current();
  return e && !e.answer && e.error !== undefined ? e.error : undefined;
});
export const loading = computed(() => !answer() && failedLoad() === undefined);
export const status = computed(() => {
  const e = current();
  if (!e || !e.answer) return '';
  if (e.busy) return 'refreshing';
  return e.error !== undefined ? `could not refresh: ${e.error}` : '';
});
export const canRetry = computed(() => {
  const e = current();
  return !!e && !e.busy && e.error !== undefined;
});

const patch = (key: string, change: Partial<Entry>) =>
  entries({ ...entries(), [key]: { ...entries()[key], busy: false, ...change } });

const settle = <T>(p: Promise<T>, ok: (v: T) => void, bad: (e: Error) => void) => {
  p.then(ok, bad);
};

export const read = () => {
  const n = page();
  const text = search();
  const key = keyOf(n, text);
  const id = ++counter;
  seqs[key] = id;
  const mine = epoch;
  patch(key, { busy: true, error: undefined });
  const ok = (result: Answer) => {
    if (mine !== epoch || seqs[key] !== id) return;
    patch(key, { answer: result, busy: false, error: undefined });
  };
  const bad = (error: Error) => {
    if (mine !== epoch || seqs[key] !== id) return;
    patch(key, { busy: false, error: error.message });
  };
  settle(fetchOrders(n, text), ok, bad);
};

export const goTo = (n: number) => {
  page(n);
  read();
};
export const setSearch = (text: string) => {
  search(text);
  page(1);
  read();
};
export const refresh = () => {
  epoch++;
  entries({});
  notice('');
  read();
};
export const archive = (id: number) => {
  notice('');
  archived([...archived(), id]);
  const bad = (error: Error) => {
    archived(archived().filter((x) => x !== id));
    notice(`could not archive #${id}: ${error.message}`);
  };
  settle(archiveOrder(id), read, bad);
};
