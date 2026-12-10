import { fetchCart, setQuantity, type CartLine } from './api.js';

export interface Snapshot {
  /** the first load: loading until a cart arrives, error if it failed */
  phase: 'loading' | 'error' | 'ready';
  loadError: string;
  /** the cart the server last gave */
  base: CartLine[];
  /** quantities the user chose that the cart read after their save has not yet replaced */
  overrides: Readonly<Record<number, number>>;
  /** saves in the air */
  saving: number;
  /** the message of the last failure, '' when none */
  failure: string;
}

export interface ShownLine extends CartLine {
  lineTotal: number;
}

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export class CartStore {
  private snapshot: Snapshot = {
    phase: 'loading',
    loadError: '',
    base: [],
    overrides: {},
    saving: 0,
    failure: '',
  };
  private listeners = new Set<() => void>();
  private started = false;
  private seq = 0;
  /** the latest change for each line */
  private latest = new Map<number, number>();
  /** for a line whose latest save was accepted: the first fetch whose answer replaces the chosen quantity */
  private awaiting = new Map<number, { seq: number; fetchId: number }>();
  private fetchCounter = 0;
  private lastApplied = 0;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): Snapshot => this.snapshot;

  private update(patch: Partial<Snapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) listener();
  }

  /** asks for the cart the first time; safe to call more than once */
  start(): void {
    if (this.started) return;
    this.started = true;
    this.load(false);
  }

  retry = (): void => {
    this.load(true);
  };

  refresh = (): void => {
    this.load(false);
  };

  private load(retry: boolean): void {
    const fetchId = ++this.fetchCounter;
    this.update(retry ? { failure: '', phase: 'loading', loadError: '' } : { failure: '' });
    fetchCart().then(
      (cart) => {
        if (fetchId < this.lastApplied) return;
        this.lastApplied = fetchId;
        const overrides = { ...this.snapshot.overrides };
        for (const [id, wait] of this.awaiting) {
          if (wait.fetchId <= fetchId && this.latest.get(id) === wait.seq) {
            delete overrides[id];
            this.awaiting.delete(id);
          }
        }
        this.update({ base: cart, overrides, phase: 'ready', loadError: '' });
      },
      (err: unknown) => {
        const message = messageOf(err);
        if (this.snapshot.phase === 'ready') {
          this.update({ failure: `could not refresh: ${message}` });
        } else {
          this.update({ phase: 'error', loadError: message });
        }
      },
    );
  }

  shownQuantity(id: number): number | undefined {
    const override = this.snapshot.overrides[id];
    if (override !== undefined) return override;
    return this.snapshot.base.find((line) => line.id === id)?.quantity;
  }

  change = (id: number, delta: number): void => {
    const current = this.shownQuantity(id);
    if (current === undefined) return;
    const quantity = current + delta;
    if (quantity < 0) return;
    const seq = ++this.seq;
    this.latest.set(id, seq);
    this.awaiting.delete(id);
    this.update({
      overrides: { ...this.snapshot.overrides, [id]: quantity },
      saving: this.snapshot.saving + 1,
      failure: '',
    });
    setQuantity(id, quantity).then(
      () => {
        this.update({ saving: this.snapshot.saving - 1 });
        if (this.latest.get(id) === seq) {
          this.awaiting.set(id, { seq, fetchId: this.fetchCounter + 1 });
        }
        this.load(false);
      },
      (err: unknown) => {
        const patch: Partial<Snapshot> = {
          saving: this.snapshot.saving - 1,
          failure: `could not save: ${messageOf(err)}`,
        };
        if (this.latest.get(id) === seq) {
          const overrides = { ...this.snapshot.overrides };
          delete overrides[id];
          patch.overrides = overrides;
          this.awaiting.delete(id);
        }
        this.update(patch);
      },
    );
  };
}

/** the lines as shown: the server's cart with the user's chosen quantities, those above 0 */
export function shownLines(snapshot: Snapshot): ShownLine[] {
  const lines: ShownLine[] = [];
  for (const line of snapshot.base) {
    const quantity = snapshot.overrides[line.id] ?? line.quantity;
    if (quantity > 0) lines.push({ ...line, quantity, lineTotal: line.price * quantity });
  }
  return lines;
}

export const money = (amount: number): string => `R${amount.toFixed(2)}`;
