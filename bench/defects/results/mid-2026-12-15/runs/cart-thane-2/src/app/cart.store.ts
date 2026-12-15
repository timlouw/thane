import { action, batch, computed, effect, signal } from 'thane';
import { fetchCart, setQuantity } from '../api.js';

type Counts = Record<number, number>;

const cart = computed(async () => fetchCart());

const serverLines = signal<{ id: number; title: string; price: number; quantity: number }[]>([]);
export const loadedOnce = signal(false);
const chosen = signal<Counts>({});
const inflight = signal<Counts>({});
const ready = signal<Counts>({});
const saving = signal(0);
const failure = signal('');

export const firstLoading = () => !loadedOnce() && cart.loading();
export const firstError = () => (loadedOnce() ? '' : cart.error() ? String((cart.error() as Error).message) : '');
export const retry = () => cart.reload();
export const refresh = () => cart.reload();

effect(() => {
  const value = cart();
  if (!value) return;
  batch(() => {
    serverLines(value);
    loadedOnce(true);
    const keep: Counts = {};
    const keepReady: Counts = {};
    for (const key of Object.keys(chosen())) {
      const id = Number(key);
      if (ready()[id]) continue;
      keep[id] = chosen()[id];
      if (ready()[id]) keepReady[id] = 1;
    }
    chosen(keep);
    ready(keepReady);
  });
});

effect(() => {
  if (cart.loading()) failure('');
});

effect(() => {
  const error = cart.error();
  if (error && loadedOnce()) failure(`could not refresh: ${(error as Error).message}`);
});

export const lines = computed(() =>
  serverLines()
    .map((line) => ({ ...line, quantity: chosen()[line.id] ?? line.quantity }))
    .filter((line) => line.quantity > 0),
);
export const total = () => `Total: R${lines().reduce((sum, line) => sum + line.price * line.quantity, 0).toFixed(2)}`;
export const count = () => {
  const n = lines().reduce((sum, line) => sum + line.quantity, 0);
  return n === 1 ? '1 item' : `${n} items`;
};
export const status = () => (saving() > 0 ? 'saving' : failure());
export const lineText = (title: string, quantity: number, price: number) =>
  `${title} x${quantity} R${(price * quantity).toFixed(2)}`;

const save = action(async (id: number, quantity: number) => {
  try {
    await setQuantity(id, quantity);
    batch(() => {
      saving(saving() - 1);
      inflight({ ...inflight(), [id]: inflight()[id] - 1 });
      if (inflight()[id] === 0) ready({ ...ready(), [id]: 1 });
    });
    cart.reload();
  } catch (error) {
    batch(() => {
      saving(saving() - 1);
      inflight({ ...inflight(), [id]: inflight()[id] - 1 });
      if (inflight()[id] === 0) {
        const next = { ...chosen() };
        delete next[id];
        chosen(next);
      }
      failure(`could not save: ${(error as Error).message}`);
    });
  }
});
export const saveFailed = () => save.error();

export const change = (id: number, quantity: number) => {
  batch(() => {
    failure('');
    saving(saving() + 1);
    inflight({ ...inflight(), [id]: (inflight()[id] ?? 0) + 1 });
    chosen({ ...chosen(), [id]: Math.max(0, quantity) });
    const next = { ...ready() };
    delete next[id];
    ready(next);
  });
  save(id, Math.max(0, quantity));
};
