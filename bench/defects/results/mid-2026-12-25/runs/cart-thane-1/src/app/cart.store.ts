import { action, computed, signal } from 'thane';
import { fetchCart, setQuantity, type CartLine } from '../api.js';

/** Counts accepted saves, to tell whether a read was asked before or after one */
const clock = { saves: 0, clicks: 0 };

export const cart = computed(async () => {
  const at = clock.saves;
  const lines = await fetchCart();
  return { at, lines };
});

type Edit = {
  /** saves of this line in the air */
  open: number;
  /** the latest click, unless the server declined it */
  choice: { quantity: number; click: number } | null;
  /** the latest click the server accepted, and when it last accepted a save of this line */
  confirmed: { quantity: number; click: number } | null;
  at: number;
};

const untouched: Edit = { open: 0, choice: null, confirmed: null, at: 0 };
const edits = signal<Record<number, Edit>>({});
const editOf = (id: number) => edits()[id] ?? untouched;
const put = (id: number, edit: Edit) => edits({ ...edits(), [id]: edit });

const quantityOf = (line: CartLine, readAt: number) => {
  const { open, choice, confirmed, at } = editOf(line.id);
  if (open > 0 && choice) return choice.quantity;
  return confirmed && at > readAt ? confirmed.quantity : line.quantity;
};

/** The lines as the page shows them: the user's choices over what the server last gave */
export const lines = computed(() => {
  const read = cart();
  if (!read) return [];
  return read.lines
    .map((line) => ({ ...line, quantity: quantityOf(line, read.at) }))
    .filter((line) => line.quantity > 0);
});

/** The last failure's message; `seen` is the read error that is older than it */
const note = signal<{ message: string; seen: Error | undefined }>({ message: '', seen: undefined });
const dismiss = () => note({ message: '', seen: cart.error() });
const fail = (message: string) => note({ message, seen: cart.error() });

export const status = computed(() => {
  if (Object.values(edits()).some((edit) => edit.open > 0)) return 'saving';
  const error = cart.error();
  // A first load that failed is shown by the cart itself
  if (error && cart() && error !== note().seen) return `could not refresh: ${error.message}`;
  return note().message;
});

/** Reads the cart again, and notes a failure so that a later read does not take the message away */
const reread = action(async () => {
  cart.reload();
  try {
    await cart.load();
  } catch (error) {
    if (cart()) fail(`could not refresh: ${(error as Error).message}`);
  }
});

export const refresh = () => {
  dismiss();
  reread();
};

const save = action(async (id: number, quantity: number) => {
  const click = ++clock.clicks;
  dismiss();
  put(id, { ...editOf(id), open: editOf(id).open + 1, choice: { quantity, click } });
  try {
    await setQuantity(id, quantity);
  } catch (error) {
    const edit = editOf(id);
    put(id, { ...edit, open: edit.open - 1, choice: edit.choice?.click === click ? null : edit.choice });
    fail(`could not save: ${(error as Error).message}`);
    return;
  }
  const edit = editOf(id);
  const newest = !edit.confirmed || click > edit.confirmed.click;
  put(id, {
    ...edit,
    open: edit.open - 1,
    confirmed: newest ? { quantity, click } : edit.confirmed,
    at: ++clock.saves,
  });
  await reread();
});

export const step = (id: number, by: number) => {
  const line = lines().find((line) => line.id === id);
  if (line) save(id, line.quantity + by);
};
