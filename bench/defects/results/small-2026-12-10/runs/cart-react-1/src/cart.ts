import { fetchCart, setQuantity } from './api.js';
import type { CartLine } from './api.js';

/** The quantity the user last chose for a line, with the number of that change */
export interface Choice {
  quantity: number;
  seq: number;
}

export interface CartState {
  /** the lines as the server last gave them; null until the first answer */
  server: CartLine[] | null;
  /** the message of a failed first load (or failed retry) */
  loadError: string | null;
  /** choices still shown over the server's quantities */
  choices: Record<number, Choice>;
  /** saves in the air */
  saving: number;
  /** the message of the last failed save or refresh */
  error: string | null;
}

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export class CartStore {
  private state: CartState = { server: null, loadError: null, choices: {}, saving: 0, error: null };
  private listeners = new Set<() => void>();
  private started = false;
  /** counter for user changes */
  private changes = 0;
  /** counter for cart reads, in the order they were asked */
  private issues = 0;
  /** the newest cart read whose answer was applied */
  private applied = 0;
  /** per line: the highest change whose save the server accepted */
  private acked: Record<number, number> = {};

  getState = (): CartState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private update(patch: Partial<CartState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  /** loads the cart the first time it is called; later calls do nothing */
  start(): void {
    if (this.started) return;
    this.started = true;
    this.read();
  }

  retry(): void {
    this.update({ loadError: null, error: null });
    this.read();
  }

  refresh(): void {
    this.update({ error: null });
    this.read();
  }

  change(id: number, delta: 1 | -1): void {
    const line = this.state.server?.find((l) => l.id === id);
    if (!line) return;
    const quantity = (this.state.choices[id]?.quantity ?? line.quantity) + delta;
    if (quantity < 0) return;
    const seq = ++this.changes;
    this.update({
      choices: { ...this.state.choices, [id]: { quantity, seq } },
      saving: this.state.saving + 1,
      error: null,
    });
    setQuantity(id, quantity).then(
      () => {
        this.acked[id] = Math.max(this.acked[id] ?? 0, seq);
        this.update({ saving: this.state.saving - 1 });
        this.read();
      },
      (e: unknown) => {
        const choices = { ...this.state.choices };
        if (choices[id]?.seq === seq) delete choices[id];
        this.update({
          choices,
          saving: this.state.saving - 1,
          error: `could not save: ${errorText(e)}`,
        });
      },
    );
  }

  private read(): void {
    const issue = ++this.issues;
    // a choice is settled by this read when its save was accepted before the read was asked
    const acked = { ...this.acked };
    fetchCart().then(
      (lines) => {
        if (issue < this.applied) return;
        this.applied = issue;
        const choices = Object.fromEntries(
          Object.entries(this.state.choices).filter(([id, c]) => (acked[Number(id)] ?? 0) < c.seq),
        );
        this.update({ server: lines, loadError: null, choices });
      },
      (e: unknown) => {
        if (issue < this.applied) return;
        this.applied = issue;
        if (this.state.server === null) this.update({ loadError: errorText(e) });
        else this.update({ error: `could not refresh: ${errorText(e)}` });
      },
    );
  }
}

/** the one cart the page shows */
export const cart = new CartStore();

/** the lines with the quantities the user sees, those above 0 only */
export function shownLines(state: CartState): CartLine[] {
  return (state.server ?? []).flatMap((line) => {
    const quantity = state.choices[line.id]?.quantity ?? line.quantity;
    return quantity > 0 ? [{ ...line, quantity }] : [];
  });
}

/** a price in cents, so sums stay exact */
export const cents = (price: number): number => Math.round(price * 100);

export const money = (totalCents: number): string => `R${(totalCents / 100).toFixed(2)}`;
