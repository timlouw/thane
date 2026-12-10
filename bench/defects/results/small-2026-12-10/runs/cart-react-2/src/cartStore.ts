import { fetchCart, setQuantity } from './api.js';
import type { CartLine } from './api.js';

/** The quantity the user last chose for a line, with the save that carries it */
type Choice = { quantity: number; seq: number; accepted: boolean };

export type CartLineView = { id: number; title: string; price: number; quantity: number; cents: number };

export type CartView = {
  loading: boolean;
  loadError: string | null;
  lines: CartLineView[];
  empty: boolean;
  totalCents: number;
  count: number;
  status: string;
};

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * The cart: the server's last cart, the quantities the user chose and the saves in the air.
 * A choice shows on its line until a cart read that was asked after its save was accepted, and after every
 * save for that line has answered. Answers to older cart reads are ignored.
 */
export class CartStore {
  private products: CartLine[] | null = null;
  private serverQty = new Map<number, number>();
  private choices = new Map<number, Choice>();
  private savesPerLine = new Map<number, number>();
  private savesInAir = 0;
  private loadError: string | null = null;
  private error: string | null = null;
  private changeSeq = 0;
  private fetchSeq = 0;
  private appliedFetchSeq = 0;
  private listeners = new Set<() => void>();
  private view: CartView;

  constructor() {
    this.view = this.compute();
    this.refresh(false);
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getView = (): CartView => this.view;

  /** The user adds `delta` (+1 or -1) to a line */
  change = (id: number, delta: number): void => {
    if (!this.products?.some((p) => p.id === id)) return;
    const quantity = this.displayed(id) + delta;
    if (quantity < 0) return;
    const seq = ++this.changeSeq;
    this.choices.set(id, { quantity, seq, accepted: false });
    this.savesPerLine.set(id, (this.savesPerLine.get(id) ?? 0) + 1);
    this.savesInAir++;
    this.error = null;
    this.publish();
    setQuantity(id, quantity).then(
      (saved) => this.saved(id, seq, saved.quantity),
      (e: unknown) => this.declined(id, seq, messageOf(e)),
    );
  };

  /** Asks the server for the cart. The first answer (or failure) of the page is the load. */
  refresh(userInitiated: boolean): void {
    if (userInitiated) this.error = null;
    if (this.products === null) this.loadError = null;
    const seq = ++this.fetchSeq;
    // The choices whose saves were accepted before this read was asked: only these may be cleared by its answer
    const acked = new Map<number, number>();
    for (const [id, c] of this.choices) if (c.accepted) acked.set(id, c.seq);
    this.publish();
    fetchCart().then(
      (lines) => {
        if (seq < this.appliedFetchSeq) return;
        this.appliedFetchSeq = seq;
        this.products = lines;
        this.loadError = null;
        for (const line of lines) this.serverQty.set(line.id, line.quantity);
        for (const [id, c] of this.choices) {
          if (acked.get(id) === c.seq && !this.savesPerLine.has(id)) this.choices.delete(id);
        }
        this.publish();
      },
      (e: unknown) => {
        if (this.products === null) this.loadError = messageOf(e);
        else if (seq === this.fetchSeq) this.error = `could not refresh: ${messageOf(e)}`;
        this.publish();
      },
    );
  }

  private saved(id: number, seq: number, quantity: number): void {
    this.settle(id);
    this.serverQty.set(id, quantity);
    const choice = this.choices.get(id);
    if (choice?.seq === seq) choice.accepted = true;
    this.publish();
    this.refresh(false);
  }

  private declined(id: number, seq: number, message: string): void {
    this.settle(id);
    if (this.choices.get(id)?.seq === seq) this.choices.delete(id);
    this.error = `could not save: ${message}`;
    this.publish();
  }

  private settle(id: number): void {
    this.savesInAir--;
    const left = (this.savesPerLine.get(id) ?? 1) - 1;
    if (left === 0) this.savesPerLine.delete(id);
    else this.savesPerLine.set(id, left);
  }

  private displayed(id: number): number {
    return this.choices.get(id)?.quantity ?? this.serverQty.get(id) ?? 0;
  }

  private publish(): void {
    this.view = this.compute();
    for (const listener of this.listeners) listener();
  }

  private compute(): CartView {
    const lines: CartLineView[] = [];
    let totalCents = 0;
    let count = 0;
    for (const p of this.products ?? []) {
      const quantity = this.displayed(p.id);
      if (quantity <= 0) continue;
      const cents = Math.round(p.price * 100) * quantity;
      lines.push({ id: p.id, title: p.title, price: p.price, quantity, cents });
      totalCents += cents;
      count += quantity;
    }
    return {
      loading: this.products === null && this.loadError === null,
      loadError: this.loadError,
      lines,
      empty: this.products !== null && lines.length === 0,
      totalCents,
      count,
      status: this.savesInAir > 0 ? 'saving' : (this.error ?? ''),
    };
  }
}
