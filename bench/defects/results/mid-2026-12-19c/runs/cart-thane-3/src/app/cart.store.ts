import { action, computed, signal } from 'thane';
import { fetchCart, setQuantity } from '../api.js';
import type { CartLine } from '../api.js';

const server = signal<CartLine[]>([]);
export const phase = signal<'loading' | 'ready' | 'failed'>('loading');
export const loadError = signal('');
const pending = signal<Record<number, number>>({});
const seqs: Record<number, number> = {};
const inAir = signal(0);
const lastFailure = signal('');
let requestSeq = 0;
let appliedSeq = 0;

export const lines = computed(() =>
  server()
    .map((line) => {
      const chosen = pending()[line.id];
      return chosen === undefined ? line : { ...line, quantity: chosen };
    })
    .filter((line) => line.quantity > 0),
);
export const total = computed(() => lines().reduce((sum, line) => sum + line.price * line.quantity, 0));
export const count = computed(() => lines().reduce((sum, line) => sum + line.quantity, 0));
export const status = computed(() => (inAir() > 0 ? 'saving' : lastFailure()));

const clearPending = (id: number) => {
  const next = { ...pending() };
  delete next[id];
  pending(next);
};

export const load = action(async () => {
  phase('loading');
  const mine = ++requestSeq;
  try {
    const rows = await fetchCart();
    if (mine > appliedSeq) {
      appliedSeq = mine;
      server(rows);
    }
    phase('ready');
  } catch (e) {
    loadError((e as Error).message);
    phase('failed');
  }
});

export const refresh = action(async () => {
  lastFailure('');
  const mine = ++requestSeq;
  try {
    const rows = await fetchCart();
    if (mine > appliedSeq) {
      appliedSeq = mine;
      server(rows);
    }
  } catch (e) {
    lastFailure(`could not refresh: ${(e as Error).message}`);
  }
});

export const save = action(async (id: number, quantity: number, mine: number) => {
  inAir(inAir() + 1);
  let accepted = false;
  try {
    await setQuantity(id, quantity);
    accepted = true;
  } catch (e) {
    lastFailure(`could not save: ${(e as Error).message}`);
  }
  inAir(inAir() - 1);
  if (!accepted) {
    if (seqs[id] === mine) clearPending(id);
    return;
  }
  // the server now holds this quantity for the line
  server(server().map((line) => (line.id === id ? { ...line, quantity } : line)));
  const reading = ++requestSeq;
  try {
    const rows = await fetchCart();
    if (reading > appliedSeq) {
      appliedSeq = reading;
      server(rows);
    }
  } catch (e) {
    lastFailure(`could not refresh: ${(e as Error).message}`);
  }
  if (seqs[id] === mine) clearPending(id);
});

export const change = (id: number, quantity: number) => {
  const mine = (seqs[id] ?? 0) + 1;
  seqs[id] = mine;
  lastFailure('');
  pending({ ...pending(), [id]: quantity });
  void save(id, quantity, mine);
};
