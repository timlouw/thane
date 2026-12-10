import { action, computed, signal } from 'thane';
import { fetchCart, setQuantity, type CartLine } from '../api.js';

// What the server last gave for the cart: undefined until the first answer
const products = signal<CartLine[] | undefined>(undefined);
// The user's latest quantity for each line that a save has not yet been confirmed for by a read
const chosen = signal(new Map<number, number>());
const loadFailure = signal<{ message: string } | undefined>(undefined);
const failure = signal<string | undefined>(undefined);
const saves = signal(0); // saves in the air

// Bookkeeping that is not shown: read requests are numbered in the order they are made
let issued = 0;
let applied = 0; // the number of the read whose answer the lines show
let clicks = 0;
const latestClick = new Map<number, number>(); // line -> number of its latest change
const savesInAir = new Map<number, number>(); // line -> saves in the air
const readsAfterSave = new Map<number, number>(); // line -> the read its latest accepted save asked for

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const bump = (id: number, by: number): void => {
  savesInAir.set(id, (savesInAir.get(id) ?? 0) + by);
};
const withoutLine = (map: ReadonlyMap<number, number>, id: number): Map<number, number> =>
  new Map([...map].filter(([key]) => key !== id));

export const money = (amount: number): string => `R${amount.toFixed(2)}`;

export const lines = computed(() =>
  (products() ?? [])
    .map((line) => ({ ...line, quantity: chosen().get(line.id) ?? line.quantity }))
    .filter((line) => line.quantity > 0),
);
export const total = computed(() => lines().reduce((sum, line) => sum + line.price * line.quantity, 0));
export const count = computed(() => lines().reduce((sum, line) => sum + line.quantity, 0));
export const loading = computed(() => products() === undefined && loadFailure() === undefined);
export const empty = computed(() => products() !== undefined && lines().length === 0);
export const status = computed(() => (saves() > 0 ? 'saving' : (failure() ?? '')));
export { loadFailure };

export const lineText = (id: number): string => {
  const line = lines().find((shown) => shown.id === id);
  return line ? `${line.title} x${line.quantity} ${money(line.price * line.quantity)}` : '';
};

// Each action rethrows after it has updated the page, so its error() holds what failed (the page shows the status)
export const readCart = action(async (read: number) => {
  try {
    const answer = await fetchCart();
    if (read < applied) return;
    applied = read;
    products(answer);
    loadFailure(undefined);
    // A line keeps the user's quantity while a save of it is in the air, or while no read that followed its
    // accepted save has been applied
    chosen(
      new Map([...chosen()].filter(([id]) => (savesInAir.get(id) ?? 0) > 0 || read < (readsAfterSave.get(id) ?? 0))),
    );
  } catch (error) {
    if (read < applied) return;
    if (products() === undefined) loadFailure({ message: messageOf(error) });
    else failure(`could not refresh: ${messageOf(error)}`);
    throw error;
  }
});

export const saveLine = action(async (id: number, quantity: number, click: number) => {
  bump(id, 1);
  saves(saves() + 1);
  try {
    await setQuantity(id, quantity);
    bump(id, -1);
    saves(saves() - 1);
    const read = ++issued;
    readsAfterSave.set(id, read);
    readCart(read);
  } catch (error) {
    bump(id, -1);
    saves(saves() - 1);
    if (latestClick.get(id) === click) chosen(withoutLine(chosen(), id));
    failure(`could not save: ${messageOf(error)}`);
    throw error;
  }
});

export const change = (id: number, by: number): void => {
  const current = chosen().get(id) ?? products()?.find((line) => line.id === id)?.quantity ?? 0;
  const next = Math.max(0, current + by);
  const click = ++clicks;
  latestClick.set(id, click);
  failure(undefined);
  chosen(new Map(chosen()).set(id, next));
  saveLine(id, next, click);
};

export const refresh = (): void => {
  failure(undefined);
  loadFailure(undefined);
  readCart(++issued);
};
