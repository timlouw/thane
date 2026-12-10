// The cart: what the server last gave, with the quantities the user chose over it until they are read back
import { action, computed, effect, signal, untrack } from 'thane';
import { fetchCart, setQuantity } from '../api.js';

const messageOf = (thrown: unknown): string => (thrown instanceof Error ? thrown.message : String(thrown));

/** The server's cart; each read after the first is a refresh */
export const cart = computed(async () => {
  return await fetchCart();
});

// The latest save of each line: an earlier save's value is not shown over a later choice, whatever order the
// answers arrive in
let saves = 0;
const latest = new Map<number, number>();

/** Saves a line's quantity: shown at once, and kept until the cart read after the save is in */
export const save = action(async (id: number, quantity: number) => {
  const call = ++saves;
  latest.set(id, call);
  cart.optimistic((current) =>
    current.map((line) => (line.id === id && latest.get(id) === call ? { ...line, quantity } : line)),
  );
  await setQuantity(id, quantity);
});

/** The lines shown: those whose quantity is above 0 */
export const lines = computed(() => (cart() ?? []).filter((line) => line.quantity > 0));
export const total = computed(() => lines().reduce((sum, line) => sum + line.price * line.quantity, 0));
export const count = computed(() => lines().reduce((sum, line) => sum + line.quantity, 0));

/** Whether the cart has loaded once */
export const loaded = computed(() => cart() !== undefined);
/** The failure of the first load, while the cart has never loaded */
export const loadError = computed(() => {
  const thrown = cart.error();
  return thrown !== undefined && cart() === undefined ? `cart error: ${messageOf(thrown)}` : '';
});

// The last failure, until the next change or refresh starts
const failure = signal('');
effect(() => {
  const thrown = save.error();
  if (thrown !== undefined) failure(`could not save: ${messageOf(thrown)}`);
});
effect(() => {
  const thrown = cart.error();
  if (thrown !== undefined && untrack(() => cart()) !== undefined) failure(`could not refresh: ${messageOf(thrown)}`);
});

export const status = computed(() => (save.pending() ? 'saving' : failure()));

export const price = (amount: number): string => `R${amount.toFixed(2)}`;
export const items = (n: number): string => `${n} ${n === 1 ? 'item' : 'items'}`;

/** `more` (by 1) or `less` (by -1) on a line */
export const change = (id: number, by: number) => {
  const line = lines().find((shown) => shown.id === id);
  if (!line) return;
  failure('');
  void save(id, Math.max(0, line.quantity + by));
};

export const refresh = () => {
  failure('');
  cart.reload();
};
