import { action, batch, computed, signal } from 'thane';
import { fetchCart, setQuantity, type CartLine } from '../api.js';

/**
 * A quantity the user chose for a line, shown over what the server last gave until the server has it: every save
 * of the line has answered, and a cart read that started after the last accepted one has arrived.
 */
type Pick = {
  quantity: number;
  /** The click that chose this quantity */
  click: number;
  /** The clicks on this line whose saves are still in the air */
  saving: number[];
  /** How many reads had started when a save of this line was last accepted; null: none accepted yet */
  accepted: number | null;
};

/** The cart as the server last gave it; null until the first answer */
const server = signal<CartLine[] | null>(null);
const picks = signal<ReadonlyMap<number, Pick>>(new Map());
/** Which failure the status shows: the last one, until the next change or refresh starts */
const failure = signal<'save' | 'refresh' | null>(null);
const refreshMessage = signal('');

let clicks = 0;
let readsStarted = 0;
/** The newest read whose answer is shown */
let readsApplied = 0;

export const message = (thrown: unknown): string => (thrown instanceof Error ? thrown.message : String(thrown));

const settled = (pick: Pick) => pick.saving.length === 0 && pick.accepted !== null && readsApplied > pick.accepted;

/** Writes the picks, without those the server now has */
const writePicks = (next: Map<number, Pick>) => {
  for (const [key, value] of next) if (settled(value)) next.delete(key);
  picks(next);
};

/** Writes the line's pick (undefined: removes it) */
const writePick = (id: number, pick: Pick | undefined) => {
  const next = new Map(picks());
  if (pick) next.set(id, pick);
  else next.delete(id);
  writePicks(next);
};

export const loaded = computed(() => server() !== null);

/** The lines shown: the server's cart with the user's choices over it, those above 0 */
export const lines = computed(() =>
  (server() ?? [])
    .map((line) => {
      const pick = picks().get(line.id);
      return pick && pick.quantity !== line.quantity ? { ...line, quantity: pick.quantity } : line;
    })
    .filter((line) => line.quantity > 0),
);

export const total = computed(() => lines().reduce((sum, line) => sum + line.price * line.quantity, 0));
export const count = computed(() => lines().reduce((sum, line) => sum + line.quantity, 0));

export const rand = (amount: number) => `R${amount.toFixed(2)}`;

/** Reads the cart from the server; an answer older than the one shown is dropped */
export const read = action(async () => {
  const seq = ++readsStarted;
  try {
    const cart = await fetchCart();
    if (seq > readsApplied) {
      readsApplied = seq;
      batch(() => {
        server(cart);
        writePicks(new Map(picks()));
      });
    }
  } catch (thrown) {
    // A newer answer is already shown: this failure changes nothing
    if (seq < readsApplied) return;
    if (server() !== null) {
      batch(() => {
        refreshMessage(message(thrown));
        failure('refresh');
      });
    }
    throw thrown;
  }
});

/** Saves one click's quantity; once accepted, reads the cart again */
const save = action(async (id: number, quantity: number, click: number) => {
  try {
    await setQuantity(id, quantity);
  } catch (thrown) {
    const pick = picks().get(id);
    batch(() => {
      // The latest choice was declined: the line goes back to what the server last gave
      if (pick) writePick(id, pick.click === click ? undefined : { ...pick, saving: pick.saving.filter((c) => c !== click) });
      failure('save');
    });
    throw thrown;
  }
  const pick = picks().get(id);
  if (pick && pick.saving.includes(click)) {
    writePick(id, { ...pick, saving: pick.saving.filter((c) => c !== click), accepted: readsStarted });
  }
  void read();
});

export const firstLoadError = computed(() => (server() === null && !read.pending() ? read.error() : undefined));

export const status = computed(() => {
  if (save.pending()) return 'saving';
  const failed = failure();
  if (failed === 'save' && save.error() !== undefined) return `could not save: ${message(save.error())}`;
  if (failed === 'refresh') return `could not refresh: ${refreshMessage()}`;
  return '';
});

/** A click of `more` (+1) or `less` (-1) */
export const change = (id: number, by: number) => {
  const line = lines().find((shown) => shown.id === id);
  if (!line) return;
  const quantity = Math.max(0, line.quantity + by);
  const click = ++clicks;
  const pick = picks().get(id);
  batch(() => {
    writePick(id, { quantity, click, saving: [...(pick?.saving ?? []), click], accepted: pick?.accepted ?? null });
    failure(null);
  });
  void save(id, quantity, click);
};

export const refresh = () => {
  failure(null);
  void read();
};
