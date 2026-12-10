import { action, computed, effect, signal, untrack } from 'thane';
import { fetchCart, setQuantity, type CartLine } from '../api.js';

/** What the user has done to one line, and what the server has said of it since */
type Edit = {
  /** the latest quantity the user chose */
  quantity: number;
  /** the number of that latest save */
  latest: number;
  /** saves of this line still in the air */
  pending: number;
  /** the line shows the user's choice (false once the latest save was declined) */
  held: boolean;
  /** the cart read started after the last accepted save: the choice holds until it (or a later one) arrives */
  readAfter: number;
  /** what the last accepted save said, and when it said it */
  server?: { quantity: number; at: number };
};

/** Cart reads started, and answers (reads and accepted saves) arrived: their order */
let reads = 0;
let ticks = 0;
let saves = 0;

const message = (thrown: unknown): string => (thrown instanceof Error ? thrown.message : String(thrown));

/** The cart as the server last gave it, with the read it came from */
const cart = computed(async () => {
  const read = ++reads;
  const lines = await fetchCart();
  return { lines, read, at: ++ticks };
});

const edits = signal<Record<number, Edit>>({});
const failure = signal('');

const patch = (id: number, change: (edit: Edit) => Edit) => {
  const all = edits();
  const edit = all[id] ?? { quantity: 0, latest: 0, pending: 0, held: false, readAfter: 0 };
  edits({ ...all, [id]: change(edit) });
};

const shownQuantity = (line: CartLine, loaded: { read: number; at: number }, edit: Edit | undefined): number => {
  if (!edit) return line.quantity;
  if (edit.held) return edit.pending > 0 || loaded.read < edit.readAfter ? edit.quantity : line.quantity;
  return edit.server && edit.server.at > loaded.at ? edit.server.quantity : line.quantity;
};

/** 'loading' until the first answer, 'failed' when the first load failed, then 'ready' */
export const phase = computed(() => (cart() !== undefined ? 'ready' : cart.error() !== undefined ? 'failed' : 'loading'));
export const loadError = computed(() => message(cart.error()));

/** The lines as the page shows them */
export const lines = computed(() => {
  const loaded = cart();
  if (!loaded) return [];
  const all = edits();
  return loaded.lines
    .map((line) => ({ ...line, quantity: shownQuantity(line, loaded, all[line.id]) }))
    .filter((line) => line.quantity > 0);
});

export const totalCents = computed(() =>
  lines().reduce((sum, line) => sum + Math.round(line.price * 100) * line.quantity, 0),
);
export const itemCount = computed(() => lines().reduce((sum, line) => sum + line.quantity, 0));

/** Saves a line's quantity; shown at once, and the cart is read again when the server accepts */
export const change = action(async (id: number, quantity: number) => {
  const save = ++saves;
  failure('');
  patch(id, (edit) => ({ ...edit, quantity, latest: save, pending: edit.pending + 1, held: true }));
  try {
    const saved = await setQuantity(id, quantity);
    cart.reload();
    const read = reads;
    patch(id, (edit) => ({
      ...edit,
      pending: edit.pending - 1,
      server: { quantity: saved.quantity, at: ++ticks },
      readAfter: read,
    }));
  } catch (thrown) {
    patch(id, (edit) => ({ ...edit, pending: edit.pending - 1, held: edit.latest === save ? false : edit.held }));
    throw thrown;
  }
});

export const status = computed(() => (change.pending() ? 'saving' : failure()));

effect(() => {
  const thrown = change.error();
  if (thrown !== undefined) failure(`could not save: ${message(thrown)}`);
});

effect(() => {
  const thrown = cart.error();
  if (thrown !== undefined && untrack(() => cart()) !== undefined) failure(`could not refresh: ${message(thrown)}`);
});

export const step = (id: number, by: number) => {
  const line = lines().find((shown) => shown.id === id);
  if (line && line.quantity + by >= 0) change(id, line.quantity + by);
};

export const refresh = () => {
  failure('');
  cart.reload();
};
