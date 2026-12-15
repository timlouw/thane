import { computed, signal } from 'thane';
import { fetchCart, setQuantity, type CartLine } from '../api.js';

type Pending = { quantity: number; open: number };

const server = signal<CartLine[]>([]);
const phase = signal<'loading' | 'error' | 'ready'>('loading');
const loadError = signal('');
const pending = signal<Record<number, Pending>>({});
const saves = signal(0);
const failure = signal('');

let sequence = 0;
let applied = 0;

export const cartPhase = phase;
export const cartLoadError = loadError;

const quantityOf = (line: CartLine): number => {
  const held = pending()[line.id];
  return held ? held.quantity : line.quantity;
};

const visible = computed(() => server().filter((line) => quantityOf(line) > 0));
export const lineIds = computed(() => visible().map((line) => line.id));

const find = (id: number): CartLine | undefined => server().find((line) => line.id === id);

const money = (value: number) => `R${value.toFixed(2)}`;

export const lineText = (id: number): string => {
  const line = find(id);
  if (!line) return '';
  const q = quantityOf(line);
  return `${line.title} x${q} ${money(line.price * q)}`;
};

export const totalText = () => `Total: ${money(visible().reduce((sum, line) => sum + line.price * quantityOf(line), 0))}`;
export const countText = () => {
  const n = visible().reduce((sum, line) => sum + quantityOf(line), 0);
  return n === 1 ? '1 item' : `${n} items`;
};
export const statusText = () => (saves() > 0 ? 'saving' : failure());

const update = (id: number, change: (held: Pending) => Pending | undefined) => {
  const next = { ...pending() };
  const held = next[id];
  if (!held) return;
  const result = change(held);
  if (result) next[id] = result;
  else delete next[id];
  pending(next);
};

const settle = (id: number) => update(id, (held) => ({ ...held, open: held.open - 1 }));

const sweep = () => {
  const next: Record<number, Pending> = {};
  for (const [key, held] of Object.entries(pending())) if (held.open > 0) next[Number(key)] = held;
  pending(next);
};

const arrived = (mine: number, lines: CartLine[]) => {
  if (mine > applied) {
    applied = mine;
    server(lines);
  }
  phase('ready');
};

const failed = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  if (phase() === 'ready') failure(`could not refresh: ${message}`);
  else {
    loadError(message);
    phase('error');
  }
};

export const load = (after?: number) => {
  const mine = ++sequence;
  failure('');
  if (phase() !== 'ready') phase('loading');
  const done = (lines: CartLine[]) => {
    arrived(mine, lines);
    if (after !== undefined) settle(after);
    sweep();
  };
  const bad = (error: unknown) => {
    failed(error);
    if (after !== undefined) settle(after);
  };
  fetchCart().then(done, bad);
};

export const change = (id: number, delta: number) => {
  const line = find(id);
  if (!line) return;
  const quantity = Math.max(0, quantityOf(line) + delta);
  if (quantity === quantityOf(line)) return;
  failure('');
  const held = pending()[id];
  pending({ ...pending(), [id]: { quantity, open: (held ? held.open : 0) + 1 } });
  saves(saves() + 1);
  const accepted = () => {
    saves(saves() - 1);
    load(id);
  };
  const declined = (error: unknown) => {
    saves(saves() - 1);
    failure(`could not save: ${error instanceof Error ? error.message : String(error)}`);
    settle(id);
    sweep();
  };
  setQuantity(id, quantity).then(accepted, declined);
};
