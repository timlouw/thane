import { action, computed, signal } from 'thane';
import { fetchCart, setQuantity, type CartLine } from '../api.js';

/** Orders the reads of the cart against the accepted saves */
const clock = { now: 0 };

export const cart = computed(async () => {
  const asked = ++clock.now;
  const lines = await fetchCart();
  return { asked, lines };
});

type Choice = { click: number; quantity: number };
/** What the user chose for one line: the saves in the air, and the latest choice the server accepted */
type Line = { saving: Choice[]; accepted?: Choice; acceptedAt: number };

const changes = signal<ReadonlyMap<number, Line>>(new Map());
const lineOf = (id: number): Line => changes().get(id) ?? { saving: [], acceptedAt: 0 };
const put = (id: number, line: Line) => changes(new Map(changes()).set(id, line));
const later = (a: Choice | undefined, b: Choice) => (a && a.click > b.click ? a : b);

/** The user's choice holds until a read asked after the last accepted save of the line has arrived */
const quantityOf = (server: CartLine, asked: number) => {
  const { saving, accepted, acceptedAt } = lineOf(server.id);
  if (saving.length) return saving.reduce(later, accepted ?? saving[0]!).quantity;
  return accepted && asked < acceptedAt ? accepted.quantity : server.quantity;
};

export const lines = computed(() => {
  const read = cart();
  if (!read) return [];
  return read.lines
    .map((line) => ({ ...line, quantity: quantityOf(line, read.asked) }))
    .filter((line) => line.quantity > 0);
});
export const total = computed(() => lines().reduce((sum, line) => sum + line.price * line.quantity, 0));
export const count = computed(() => lines().reduce((sum, line) => sum + line.quantity, 0));

const saveFailure = signal('');
/** A failed refresh that a later change or failed save has replaced in the status */
const oldRefreshError = signal<Error | undefined>(undefined);

export const status = computed(() => {
  if ([...changes().values()].some((line) => line.saving.length > 0)) return 'saving';
  const error = cart.error();
  if (cart() && error && error !== oldRefreshError()) return `could not refresh: ${error.message}`;
  return saveFailure();
});

export const save = action(async (id: number, quantity: number) => {
  const choice = { click: ++clock.now, quantity };
  saveFailure('');
  oldRefreshError(cart.error());
  put(id, { ...lineOf(id), saving: [...lineOf(id).saving, choice] });
  const rest = () => lineOf(id).saving.filter((other) => other !== choice);
  try {
    await setQuantity(id, quantity);
  } catch (error) {
    saveFailure(`could not save: ${error instanceof Error ? error.message : String(error)}`);
    oldRefreshError(cart.error());
    put(id, { ...lineOf(id), saving: rest() });
    return;
  }
  put(id, { saving: rest(), accepted: later(lineOf(id).accepted, choice), acceptedAt: ++clock.now });
  cart.reload();
});

export const refresh = () => {
  saveFailure('');
  cart.reload();
};
