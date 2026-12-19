import { action, computed, signal } from 'thane';
import { archiveOrder, fetchOrders } from '../api.js';
import type { OrderPage } from '../api.js';

const cacheSig = signal<Map<string, OrderPage>>(new Map());
const errorSig = signal<Map<string, string>>(new Map());
const loadingSig = signal<Map<string, boolean>>(new Map());
const hiddenSig = signal<Set<number>>(new Set());
const tokens = new Map<string, number>();
let generation = 0;
let counter = 0;

export const page = signal(1);
export const search = signal('');
export const notice = signal('');

const keyOf = (p: number, s: string) => `${p}|${s}`;
const currentKey = computed(() => keyOf(page(), search()));

const putMap = <T>(sig: { (): Map<string, T>; (next: Map<string, T>): void }, key: string, value: T | undefined) => {
  const next = new Map(sig());
  if (value === undefined) next.delete(key);
  else next.set(key, value);
  sig(next);
};

const settle = (key: string, token: number, gen: number, result: OrderPage | Error) => {
  if (gen !== generation || tokens.get(key) !== token) return;
  putMap(loadingSig, key, undefined);
  if (result instanceof Error) {
    putMap(errorSig, key, result.message);
  } else {
    putMap(errorSig, key, undefined);
    putMap(cacheSig, key, result);
  }
};

export const read = () => {
  const p = page();
  const s = search();
  const key = keyOf(p, s);
  const token = ++counter;
  const gen = generation;
  tokens.set(key, token);
  putMap(errorSig, key, undefined);
  putMap(loadingSig, key, true);
  fetchOrders(p, s).then(
    (answer) => settle(key, token, gen, answer),
    (error) => settle(key, token, gen, error instanceof Error ? error : new Error(String(error))),
  );
};

export const setSearch = (text: string) => {
  search(text);
  page(1);
  read();
};
export const prev = () => {
  if (page() > 1) {
    page(page() - 1);
    read();
  }
};
export const next = () => {
  page(page() + 1);
  read();
};
export const refresh = () => {
  generation++;
  tokens.clear();
  cacheSig(new Map());
  errorSig(new Map());
  loadingSig(new Map());
  notice('');
  read();
};

export const archive = action(async (id: number) => {
  notice('');
  hiddenSig(new Set(hiddenSig()).add(id));
  try {
    await archiveOrder(id);
  } catch (error) {
    const rest = new Set(hiddenSig());
    rest.delete(id);
    hiddenSig(rest);
    notice(`could not archive #${id}: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  read();
});

export const answer = computed(() => cacheSig().get(currentKey()));
export const rows = computed(() => (answer()?.rows ?? []).filter((o) => !hiddenSig().has(o.id)));
export const failure = computed(() => errorSig().get(currentKey()));
export const busy = computed(() => loadingSig().get(currentKey()) === true);
export const pages = computed(() => Math.max(1, Math.ceil((answer()?.total ?? 0) / 5)));
export const status = computed(() => {
  if (!answer()) return '';
  if (busy()) return 'refreshing';
  const f = failure();
  return f === undefined ? '' : `could not refresh: ${f}`;
});
export const pagerText = computed(() => (answer() ? `Page ${page()} of ${pages()}` : `Page ${page()}`));
export const countText = computed(() => {
  const a = answer();
  if (!a) return '';
  return a.total === 1 ? '1 order' : `${a.total} orders`;
});
export const nextDisabled = computed(() => !answer() || page() >= pages());
