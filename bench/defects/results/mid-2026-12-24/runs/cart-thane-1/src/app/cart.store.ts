import { action, computed, signal } from 'thane';
import { fetchCart, setQuantity, type CartLine } from '../api.js';

/** The cart as last read. A newer read overtakes an older one, so a late answer is dropped. */
export const cart = computed(async () => await fetchCart());

/** The latest unconfirmed choice for each line */
const choices = signal(new Map<number, CartLine>());
/** Quantities accepted by the server after the read `at`; the next read replaces them */
const accepted = signal(new Map<number, { line: CartLine; at: CartLine[] | undefined }>());
/** For each line, the newest change the server has accepted */
const newestAccepted = new Map<number, number>();
let changes = 0;

export const saving = signal(0);
export const failure = signal('');

export const lines = computed(() => {
  const read = cart();
  const byId = new Map((read ?? []).map((line) => [line.id, line]));
  for (const [id, saved] of accepted()) if (saved.at === read) byId.set(id, saved.line);
  for (const [id, line] of choices()) byId.set(id, line);
  return [...byId.values()].filter((line) => line.quantity > 0);
});
export const total = computed(() => lines().reduce((sum, line) => sum + line.price * line.quantity, 0));
export const count = computed(() => lines().reduce((sum, line) => sum + line.quantity, 0));

/** Waits for the newest read. Returns what to report when it fails; the lines then stay as they are. */
const readAgain = async () => {
  cart.reload();
  try {
    await cart.load();
  } catch (error) {
    // A cart that never loaded shows its own error
    if (cart()) return `could not refresh: ${(error as Error).message}`;
  }
  return '';
};

export const refresh = action(async () => {
  failure('');
  failure((await readAgain()) || failure());
});

export const change = action(async (id: number, delta: number) => {
  const line = lines().find((line) => line.id === id);
  if (!line) return;
  const number = ++changes;
  const chosen = { ...line, quantity: line.quantity + delta };
  const forget = () => {
    // A later change of this line keeps its own choice
    if (choices().get(id) !== chosen) return;
    const rest = new Map(choices());
    rest.delete(id);
    choices(rest);
  };
  failure('');
  choices(new Map(choices()).set(id, chosen));
  saving(saving() + 1);
  let saved: { quantity: number };
  try {
    saved = await setQuantity(id, chosen.quantity);
  } catch (error) {
    failure(`could not save: ${(error as Error).message}`);
    forget();
    return;
  } finally {
    saving(saving() - 1);
  }
  if (number > (newestAccepted.get(id) ?? 0)) {
    newestAccepted.set(id, number);
    accepted(new Map(accepted()).set(id, { line: { ...chosen, quantity: saved.quantity }, at: cart() }));
  }
  failure((await readAgain()) || failure());
  forget();
});
