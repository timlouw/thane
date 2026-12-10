import { action, computed, effect, signal, untrack } from 'thane';
import { fetchCart, setQuantity, type CartLine } from '../api.js';

type Phase = 'loading' | 'error' | 'ready';
// The user's latest choice for a line. acceptedAt is set when the server accepted that choice: the choice is
// shown until a cart read asked after that moment arrives.
type Choice = { quantity: number; seq: number; acceptedAt?: number };

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));
/** an amount in cents as a price: `R120.00` */
export const money = (cents: number): string => `R${(cents / 100).toFixed(2)}`;

export const phase = signal<Phase>('loading');
export const loadError = signal('');
/** the last failure, until the next change or refresh starts */
const failure = signal('');
/** the cart as the last applied read gave it */
const products = signal<CartLine[]>([]);
const choices = signal<ReadonlyMap<number, Choice>>(new Map());

// Bookkeeping no template reads
let stamp = 0; // orders the reads and the saves in time
let applied = 0; // the stamp of the newest read applied so far
let latestSeq = 0;
const inAir = new Map<number, number>(); // line id -> its saves in the air
const settledAt = new Map<number, number>(); // line id -> when its last save answered

const shownQuantity = (id: number): number =>
  choices().get(id)?.quantity ?? products().find((line) => line.id === id)?.quantity ?? 0;

export const visible = computed(() => products().filter((line) => shownQuantity(line.id) > 0));
export const total = computed(() => {
  const cents = visible().reduce((sum, line) => sum + Math.round(line.price * 100) * shownQuantity(line.id), 0);
  return `Total: ${money(cents)}`;
});
export const count = computed(() => {
  const items = visible().reduce((sum, line) => sum + shownQuantity(line.id), 0);
  return `${items} ${items === 1 ? 'item' : 'items'}`;
});
export const lineText = (line: CartLine): string => {
  const quantity = shownQuantity(line.id);
  return `${line.title} x${quantity} ${money(Math.round(line.price * 100) * quantity)}`;
};

const setChoice = (id: number, choice: Choice | undefined): void => {
  const next = new Map(choices());
  if (choice) next.set(id, choice);
  else next.delete(id);
  choices(next);
};

/**
 * Drops the choices whose save was accepted, when the read was asked after every save of their line had answered
 * and no save of the line is in the air now: only then does the read show the server with that choice in it.
 */
const clearAccepted = (readAt: number): void => {
  const next = new Map(choices());
  for (const [id, choice] of next) {
    const answered = readAt > (settledAt.get(id) ?? 0);
    if (choice.acceptedAt !== undefined && answered && !inAir.has(id)) next.delete(id);
  }
  choices(next);
};

const settle = (id: number): void => {
  const left = (inAir.get(id) ?? 1) - 1;
  if (left > 0) inAir.set(id, left);
  else inAir.delete(id);
  settledAt.set(id, ++stamp);
};

// A read of the cart. Reads that were asked before a newer one was applied are dropped: the newer answer is the
// server's latest state. A failed read throws, and the effect below shows it.
const load = action(async (at: number) => {
  try {
    const cart = await fetchCart();
    if (at < applied) return;
    applied = at;
    products(cart);
    phase('ready');
    clearAccepted(at);
  } catch (error) {
    if (at < applied) return;
    throw error;
  }
});

// A save of one quantity. A declined save throws, and the effect below shows it.
const save = action(async (id: number, quantity: number, mine: number) => {
  try {
    await setQuantity(id, quantity);
  } catch (error) {
    settle(id);
    if (choices().get(id)?.seq === mine) setChoice(id, undefined); // the line goes back to the server's quantity
    else if (choices().get(id)?.acceptedAt !== undefined && !inAir.has(id)) refresh();
    throw error;
  }
  settle(id);
  const choice = choices().get(id);
  if (choice?.seq === mine) setChoice(id, { ...choice, acceptedAt: ++stamp });
  refresh();
});

export const refresh = (): void => {
  const at = ++stamp;
  failure('');
  void load(at);
};

export const retry = (): void => {
  phase('loading');
  refresh();
};

export const change = (id: number, delta: number): void => {
  const quantity = shownQuantity(id) + delta;
  const mine = ++latestSeq;
  failure('');
  setChoice(id, { quantity, seq: mine });
  inAir.set(id, (inAir.get(id) ?? 0) + 1);
  void save(id, quantity, mine);
};

export const status = computed(() => (save.pending() ? 'saving' : failure()));

// Failures reach the page here: a failed read shows as the cart's error or, once the cart is loaded, as a failed
// refresh; a declined save as a failed save. Each effect reads only its own action's error.
effect(() => {
  const error = load.error();
  if (error === undefined) return;
  untrack(() => {
    if (phase() === 'ready') failure(`could not refresh: ${messageOf(error)}`);
    else {
      loadError(messageOf(error));
      phase('error');
    }
  });
});
effect(() => {
  const error = save.error();
  if (error !== undefined) untrack(() => failure(`could not save: ${messageOf(error)}`));
});
