import { computed, signal } from 'thane';
import { fetchCart, setQuantity } from '../api.js';

export type Line = { id: number; title: string; price: number; quantity: number };

const server = signal<Line[]>([]);
const chosen = signal<Record<number, number>>({});
export const phase = signal<'loading' | 'error' | 'ready'>('loading');
export const loadError = signal('');
const inAir = signal(0);
const failure = signal('');

const clicks = new Map<number, number>();
const flying = new Map<number, number>();
let startSeq = 0;
let appliedSeq = 0;

const shownQuantity = (line: Line): number => chosen()[line.id] ?? line.quantity;

export const lines = computed(() =>
  server()
    .map((line) => ({ ...line, quantity: shownQuantity(line) }))
    .filter((line) => line.quantity > 0),
);
export const total = computed(() => lines().reduce((sum, line) => sum + line.price * line.quantity, 0));
export const count = computed(() => lines().reduce((sum, line) => sum + line.quantity, 0));
export const status = computed(() => (inAir() > 0 ? 'saving' : failure()));

export const money = (n: number): string => `R${n.toFixed(2)}`;

const applyCart = (seq: number, cart: Line[], snap: Map<number, number>): void => {
  if (seq < appliedSeq) return;
  appliedSeq = seq;
  server(cart);
  const next = { ...chosen() };
  for (const [id, n] of snap) {
    if (clicks.get(id) === n && (flying.get(id) ?? 0) === 0) delete next[id];
  }
  chosen(next);
  phase('ready');
};

const failCart = (message: string): void => {
  if (phase() === 'ready') failure(`could not refresh: ${message}`);
  else {
    phase('error');
    loadError(message);
  }
};

export const refresh = (): void => {
  const seq = ++startSeq;
  failure('');
  if (phase() !== 'ready') phase('loading');
  const snap = new Map<number, number>();
  for (const id of Object.keys(chosen())) {
    const n = Number(id);
    if ((flying.get(n) ?? 0) === 0) snap.set(n, clicks.get(n) ?? 0);
  }
  fetchCart().then(
    (cart) => applyCart(seq, cart, snap),
    (error: Error) => failCart(error.message),
  );
};

const saved = (): void => {
  inAir(inAir() - 1);
  refresh();
};

const declined = (id: number, version: number, message: string): void => {
  inAir(inAir() - 1);
  failure(`could not save: ${message}`);
  if (clicks.get(id) === version) {
    const next = { ...chosen() };
    delete next[id];
    chosen(next);
  }
};

const change = (id: number, delta: number): void => {
  const line = server().find((l) => l.id === id);
  if (!line) return;
  const quantity = Math.max(0, shownQuantity(line) + delta);
  const version = (clicks.get(id) ?? 0) + 1;
  clicks.set(id, version);
  flying.set(id, (flying.get(id) ?? 0) + 1);
  chosen({ ...chosen(), [id]: quantity });
  failure('');
  inAir(inAir() + 1);
  setQuantity(id, quantity).then(
    () => {
      flying.set(id, (flying.get(id) ?? 1) - 1);
      saved();
    },
    (error: Error) => {
      flying.set(id, (flying.get(id) ?? 1) - 1);
      declined(id, version, error.message);
    },
  );
};

export const more = (id: number): void => change(id, 1);
export const less = (id: number): void => change(id, -1);
