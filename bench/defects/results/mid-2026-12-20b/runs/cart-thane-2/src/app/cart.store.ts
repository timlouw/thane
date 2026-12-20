import { action, computed, signal } from 'thane';
import { fetchCart, setQuantity } from '../api.js';

export type Line = { id: number; title: string; price: number; quantity: number };

const server = signal<Line[]>([]);
const loaded = signal(false);
export const cartError = signal<string | null>(null);
export const status = signal('');
export const savingCount = signal(0);
// quantity the user chose per line, shown until the cart read after its save arrives
const chosen = signal<Record<number, number>>({});

const version: Record<number, number> = {};
const accepted: Record<number, number> = {};
const inflight: Record<number, number> = {};
let fetchSeq = 0;
let appliedSeq = 0;

export const loading = computed(() => !loaded() && cartError() === null);
export const lines = computed(() => {
  const over = chosen();
  return server()
    .map((line) => ({ ...line, quantity: line.id in over ? over[line.id]! : line.quantity }))
    .filter((line) => line.quantity > 0);
});
export const total = computed(() => {
  let cents = 0;
  for (const line of lines()) cents += Math.round(line.price * 100) * line.quantity;
  return `Total: R${(cents / 100).toFixed(2)}`;
});
export const count = computed(() => {
  let n = 0;
  for (const line of lines()) n += line.quantity;
  return `${n} ${n === 1 ? 'item' : 'items'}`;
});
export const statusText = computed(() => (savingCount() > 0 ? 'saving' : status()));
export const money = (value: number) => `R${value.toFixed(2)}`;

export const load = action(async () => {
  const seq = ++fetchSeq;
  const covers: Record<number, number> = {};
  for (const key of Object.keys(accepted)) {
    const id = Number(key);
    if (accepted[id] === version[id] && !inflight[id]) covers[id] = version[id]!;
  }
  if (!loaded()) cartError(null);
  status('');
  try {
    const data = await fetchCart();
    if (seq > appliedSeq) {
      appliedSeq = seq;
      server(data);
      loaded(true);
      cartError(null);
      const over = { ...chosen() };
      for (const key of Object.keys(covers)) {
        const id = Number(key);
        if (version[id] === covers[id]) delete over[id];
      }
      chosen(over);
    }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (!loaded()) cartError(message);
    else status(`could not refresh: ${message}`);
  }
});

export const retry = action(async () => {
  cartError(null);
  await load();
});

export const change = action(async (id: number, delta: number) => {
  const current = lines().find((line) => line.id === id);
  const next = Math.max(0, (current?.quantity ?? 0) + delta);
  const mine = (version[id] = (version[id] ?? 0) + 1);
  inflight[id] = (inflight[id] ?? 0) + 1;
  chosen({ ...chosen(), [id]: next });
  status('');
  savingCount(savingCount() + 1);
  let ok = false;
  try {
    await setQuantity(id, next);
    ok = true;
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    inflight[id] = inflight[id]! - 1;
    savingCount(savingCount() - 1);
    if (version[id] === mine) {
      const over = { ...chosen() };
      delete over[id];
      chosen(over);
    }
    status(`could not save: ${message}`);
  }
  if (ok) {
    inflight[id] = inflight[id]! - 1;
    accepted[id] = mine;
    savingCount(savingCount() - 1);
    await load();
  }
});
