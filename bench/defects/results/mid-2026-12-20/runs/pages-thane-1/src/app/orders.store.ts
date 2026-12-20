import { action, computed, signal, untrack } from 'thane';
import type { Action, AsyncComputed } from 'thane';
import { archiveOrder, fetchOrders } from '../api.js';
import type { OrderPage } from '../api.js';

export const search = signal('');
export const page = signal(1);

const keyOf = (p: number, s: string): string => `${p}\u0000${s}`;
const reads = signal(new Map<string, AsyncComputed<OrderPage>>());
export const currentKey = computed(() => keyOf(page(), search()));
const current = computed(() => reads().get(currentKey()));

export const entry = computed(() => {
  const read = current();
  return read ? read() : undefined;
});
export const failure = computed(() => {
  const read = current();
  return read ? read.error()?.message : undefined;
});
export const reading = computed(() => {
  const read = current();
  return read ? read.loading() : false;
});
export const pages = computed(() => Math.max(1, Math.ceil((entry()?.total ?? 0) / 5)));

// archives: an id whose archive was started shows no more, unless the server declined it
const started = signal(new Set<number>());
const archives = new Map<number, Action<[]>>();
export const lastArchive = signal(0);

export const archived = computed(() => {
  const ids = new Set<number>();
  for (const id of started()) if (!archives.get(id)?.error()) ids.add(id);
  return ids;
});
export const rows = computed(() => (entry()?.rows ?? []).filter((order) => !archived().has(order.id)));
export const notice = computed(() => {
  const id = lastArchive();
  const error = id ? archives.get(id)?.error() : undefined;
  return error ? `could not archive #${id}: ${error.message}` : '';
});

// read(): the page is asked for again if it has a read, or a read is made for it
export function read(p: number, s: string): void {
  const key = keyOf(p, s);
  const known = untrack(reads).get(key);
  if (known) {
    known.reload();
    return;
  }
  const made = computed(async () => fetchOrders(p, s));
  reads(new Map(untrack(reads)).set(key, made));
}

export function show(p: number, s: string): void {
  page(p);
  search(s);
  read(p, s);
}

export function retry(): void {
  read(untrack(page), untrack(search));
}

export function refresh(): void {
  reads(new Map());
  lastArchive(0);
  read(untrack(page), untrack(search));
}

export function archive(id: number): void {
  let save = archives.get(id);
  if (!save) {
    save = action(async () => {
      await archiveOrder(id);
      read(untrack(page), untrack(search));
    });
    archives.set(id, save);
  }
  lastArchive(id);
  started(new Set(untrack(started)).add(id));
  save();
}
