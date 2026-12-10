// The cart: what the server last answered, with the quantities the user has chosen and not yet seen read back
import { action, batch, computed, effect, signal, untrack, type ReadonlySignal } from 'thane';
import { fetchCart, setQuantity, type CartLine } from '../api.js';

/** The bookkeeping of one line the user has changed */
type Edit = {
  /** the number of the latest change */
  latest: number;
  /** saves of the line in the air */
  saving: number;
  /** how many cart reads had started when the line's last save answered: a read started after it shows the line */
  settledAt: number;
  /** the quantity the latest accepted save gave, until a read started after that save arrives */
  accepted: number | undefined;
  /** the number of the change that `accepted` is from */
  acceptedFrom: number;
  /** the latest change was declined: the line shows what the server last gave */
  declined: boolean;
};

const server = signal<CartLine[] | undefined>(undefined);
/** the cart as the server last gave it; undefined until the first answer */
export const cart: ReadonlySignal<CartLine[] | undefined> = server;
const firstLoadError = signal('');
/** the message of a failed first load */
export const loadError: ReadonlySignal<string> = firstLoadError;
/** the quantity shown over the server's, per changed line */
const chosen = signal<ReadonlyMap<number, number>>(new Map());
const lastFailure = signal('');

const edits = new Map<number, Edit>();
/** how many cart reads have started */
let reads = 0;
/** the read whose answer is shown */
let shownRead = 0;

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** the lines as they are shown: quantities above 0 */
export const lines = computed(() => {
  const over = chosen();
  return (cart() ?? [])
    .map((line) => {
      const quantity = over.get(line.id);
      return quantity === undefined ? line : { ...line, quantity };
    })
    .filter((line) => line.quantity > 0);
});
export const total = computed(() => lines().reduce((sum, line) => sum + line.price * line.quantity, 0));
export const count = computed(() => lines().reduce((sum, line) => sum + line.quantity, 0));

const withChoice = (id: number, quantity: number | undefined) => {
  const next = new Map(chosen());
  if (quantity === undefined) next.delete(id);
  else next.set(id, quantity);
  chosen(next);
};

/** the quantity the server last gave for a line */
const serverQuantity = (id: number, edit: Edit) =>
  edit.accepted ?? (cart() ?? []).find((line) => line.id === id)?.quantity ?? 0;

/** shows the answer of read number `read` */
const receive = (read: number, answer: CartLine[]) => {
  if (read < shownRead) return;
  shownRead = read;
  batch(() => {
    server(answer);
    firstLoadError('');
    const next = new Map(chosen());
    for (const [id, edit] of edits) {
      if (read <= edit.settledAt) continue;
      // The read started after the line's last accepted save: it has that save in it
      edit.accepted = undefined;
      if (edit.saving === 0) {
        edits.delete(id);
        next.delete(id);
      }
    }
    chosen(next);
  });
};

/** reads the cart from the server */
export const load = action(async () => {
  const read = ++reads;
  const answer = await fetchCart();
  receive(read, answer);
});

/** saves a line's quantity, showing it at once */
const save = action(async (id: number, quantity: number) => {
  let edit = edits.get(id);
  if (!edit) {
    edit = { latest: 0, saving: 0, settledAt: 0, accepted: undefined, acceptedFrom: 0, declined: false };
    edits.set(id, edit);
  }
  const change = ++edit.latest;
  edit.saving++;
  edit.declined = false;
  withChoice(id, quantity);
  try {
    const saved = await setQuantity(id, quantity);
    edit.saving--;
    edit.settledAt = reads;
    if (change >= edit.acceptedFrom) {
      edit.accepted = saved.quantity;
      edit.acceptedFrom = change;
      // Every later change was declined: what the server gave now is what it last gave
      if (edit.declined) withChoice(id, saved.quantity);
    }
    void load();
  } catch (error) {
    edit.saving--;
    edit.settledAt = reads;
    if (change === edit.latest) {
      edit.declined = true;
      // The latest choice was declined: the line goes back to what the server last gave
      if (edit.saving === 0 && edit.accepted === undefined) {
        edits.delete(id);
        withChoice(id, undefined);
      } else {
        withChoice(id, serverQuantity(id, edit));
      }
    }
    throw error;
  }
});

// The last failure, until the next change or refresh starts
effect(() => {
  const error = save.error();
  if (error !== undefined) lastFailure(`could not save: ${messageOf(error)}`);
});
effect(() => {
  const error = load.error();
  if (error === undefined) return;
  if (untrack(() => cart()) === undefined) firstLoadError(messageOf(error));
  else lastFailure(`could not refresh: ${messageOf(error)}`);
});

export const status = computed(() => (save.pending() ? 'saving' : lastFailure()));

/** the user changes a line's quantity by `by` */
export const change = (id: number, by: number) => {
  const shown = lines().find((line) => line.id === id);
  if (!shown) return;
  const quantity = shown.quantity + by;
  if (quantity < 0) return;
  lastFailure('');
  void save(id, quantity);
};

/** the user asks for the cart again */
export const refresh = () => {
  lastFailure('');
  firstLoadError('');
  void load();
};
