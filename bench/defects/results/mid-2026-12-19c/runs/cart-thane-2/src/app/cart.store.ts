import { action, computed, signal } from 'thane';
import { fetchCart, setQuantity } from '../api.js';

export type Line = { id: number; title: string; price: number; quantity: number };

const server = signal<Line[] | null>(null);
const chosen = signal<Record<number, number>>({});
const open = signal<Record<number, number>>({});
const saving = signal(0);
const failure = signal('');
export const loadingFirst = signal(true);
export const firstError = signal('');

let started = 0;
let applied = 0;

export const lines = computed(() => {
  const rows = server() ?? [];
  const mine = chosen();
  return rows
    .map((row) => ({ ...row, quantity: mine[row.id] ?? row.quantity }))
    .filter((row) => row.quantity > 0);
});
export const total = computed(() => `Total: R${lines().reduce((sum, row) => sum + row.price * row.quantity, 0).toFixed(2)}`);
export const count = computed(() => {
  const n = lines().reduce((sum, row) => sum + row.quantity, 0);
  return n === 1 ? '1 item' : `${n} items`;
});
export const status = computed(() => (saving() > 0 ? 'saving' : failure()));

const finish = (id: number) => {
  const left = (open()[id] ?? 1) - 1;
  const next = { ...open() };
  const mine = { ...chosen() };
  if (left <= 0) {
    delete next[id];
    delete mine[id];
  } else next[id] = left;
  open(next);
  chosen(mine);
};

const read = action(async (first: boolean) => {
  const mine = ++started;
  try {
    const rows = await fetchCart();
    if (mine > applied) {
      applied = mine;
      server(rows);
    }
    if (first) {
      firstError('');
      loadingFirst(false);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (first) {
      firstError(message);
      loadingFirst(false);
    } else failure(`could not refresh: ${message}`);
  }
});

export const load = action(async () => {
  if (server() === null) {
    firstError('');
    loadingFirst(true);
    await read(true);
  } else {
    failure('');
    await read(false);
  }
});

export const refresh = load;

export const change = action(async (id: number, delta: number) => {
  const row = (server() ?? []).find((r) => r.id === id);
  if (!row) return;
  const quantity = Math.max(0, (chosen()[id] ?? row.quantity) + delta);
  failure('');
  chosen({ ...chosen(), [id]: quantity });
  open({ ...open(), [id]: (open()[id] ?? 0) + 1 });
  saving(saving() + 1);
  let accepted = false;
  try {
    await setQuantity(id, quantity);
    accepted = true;
  } catch (error) {
    failure(`could not save: ${error instanceof Error ? error.message : String(error)}`);
  }
  saving(saving() - 1);
  if (accepted) {
    await read(false);
  }
  finish(id);
});
