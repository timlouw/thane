import { computed, signal } from 'thane';
import { fetchCart, setQuantity } from '../api.js';
import type { CartLine } from '../api.d.ts';

const server = signal<CartLine[]>([]);
const loadState = signal<'loading' | 'error' | 'ready'>('loading');
const loadMessage = signal('');
const choices = signal<Record<number, number>>({});
const savesInAir = signal(0);
const failure = signal('');

export const state = loadState;
export const errorText = loadMessage;
export const statusText = computed(() => (savesInAir() > 0 ? 'saving' : failure()));

export const lines = computed(() =>
  server()
    .map((line) => ({ ...line, quantity: choices()[line.id] ?? line.quantity }))
    .filter((line) => line.quantity > 0),
);
const cents = (line: CartLine) => Math.round(line.price * 100) * line.quantity;
export const totalText = computed(() => `Total: R${(lines().reduce((sum, line) => sum + cents(line), 0) / 100).toFixed(2)}`);
export const countText = computed(() => {
  const n = lines().reduce((sum, line) => sum + line.quantity, 0);
  return n === 1 ? '1 item' : `${n} items`;
});
export const money = (line: CartLine) => `R${(cents(line) / 100).toFixed(2)}`;

// bookkeeping that nothing renders
const pending = new Map<number, number>();
const needFetch = new Map<number, number>();
let seq = 0;
let applied = 0;
let everLoaded = false;

const dropChoice = (id: number) => {
  const next = { ...choices() };
  delete next[id];
  choices(next);
};

const applyAnswer = (mySeq: number, data: CartLine[]) => {
  if (mySeq < applied) return;
  applied = mySeq;
  everLoaded = true;
  server(data);
  loadState('ready');
  const next = { ...choices() };
  for (const id of Object.keys(next).map(Number)) {
    const need = needFetch.get(id);
    if ((pending.get(id) ?? 0) === 0 && need !== undefined && mySeq >= need) {
      delete next[id];
      needFetch.delete(id);
    }
  }
  choices(next);
};

const applyFailure = (kind: 'load' | 'refresh', message: string) => {
  if (kind === 'load' && !everLoaded) {
    loadState('error');
    loadMessage(message);
  } else {
    failure(`could not refresh: ${message}`);
  }
};

const read = (kind: 'load' | 'refresh') => {
  const mySeq = ++seq;
  fetchCart().then(
    (data) => applyAnswer(mySeq, data),
    (error: Error) => applyFailure(kind, error.message),
  );
  return mySeq;
};

export const load = () => {
  loadState('loading');
  read('load');
};
export const refresh = () => {
  failure('');
  read('refresh');
};

const saved = (id: number) => {
  pending.set(id, (pending.get(id) ?? 1) - 1);
  savesInAir(savesInAir() - 1);
  needFetch.set(id, read('refresh'));
};
const declined = (id: number, message: string) => {
  const left = (pending.get(id) ?? 1) - 1;
  pending.set(id, left);
  savesInAir(savesInAir() - 1);
  failure(`could not save: ${message}`);
  if (left === 0) {
    needFetch.delete(id);
    dropChoice(id);
  }
};

export const change = (id: number, by: number) => {
  const line = server().find((item) => item.id === id);
  if (!line) return;
  const quantity = Math.max(0, (choices()[id] ?? line.quantity) + by);
  failure('');
  choices({ ...choices(), [id]: quantity });
  pending.set(id, (pending.get(id) ?? 0) + 1);
  needFetch.delete(id);
  savesInAir(savesInAir() + 1);
  setQuantity(id, quantity).then(
    () => saved(id),
    (error: Error) => declined(id, error.message),
  );
};

load();
