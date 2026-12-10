import { fetchCart, setQuantity, type CartLine } from './api.js';

export type ShownLine = CartLine;

export type Snapshot = {
  /** 'loading' until the first cart arrives, 'error' when no cart ever arrived and the last read failed */
  phase: 'loading' | 'error' | 'ready';
  loadError: string;
  lines: ShownLine[];
  status: string;
};

type Override = {
  quantity: number;
  /** the change this choice came from */
  seq: number;
  /** once the save of this choice is accepted: the cart read started after it */
  waitFetch: number | null;
};

type Patch = { quantity: number; seq: number; lastFetchAtAccept: number };

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export class CartStore {
  private started = false;
  /** the server's cart from its latest applied read */
  private serverLines: CartLine[] | null = null;
  private loadError: string | null = null;
  private fetchCounter = 0;
  private lastAppliedFetch = 0;
  private fetchesInAir = 0;
  private changeCounter = 0;
  private overrides = new Map<number, Override>();
  /** quantities the server accepted for a line since the read that came before */
  private patches = new Map<number, Patch>();
  private savesInAir = 0;
  private savesInAirPerLine = new Map<number, number>();
  private failure = '';
  private listeners = new Set<() => void>();
  private snapshot: Snapshot = { phase: 'loading', loadError: '', lines: [], status: '' };

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): Snapshot => this.snapshot;

  start(): void {
    if (this.started) return;
    this.started = true;
    this.read();
  }

  /** the refresh button, and retrying a failed first load */
  refresh = (): void => {
    this.failure = '';
    this.read();
  };

  more = (id: number): void => this.change(id, 1);
  less = (id: number): void => this.change(id, -1);

  private shownQuantity(line: CartLine): number {
    const override = this.overrides.get(line.id);
    if (override) return override.quantity;
    const patch = this.patches.get(line.id);
    if (patch) return patch.quantity;
    return line.quantity;
  }

  private change(id: number, delta: number): void {
    const line = this.serverLines?.find((l) => l.id === id);
    if (!line) return;
    const quantity = this.shownQuantity(line) + delta;
    if (quantity < 0) return;
    const seq = ++this.changeCounter;
    this.overrides.set(id, { quantity, seq, waitFetch: null });
    this.failure = '';
    this.savesInAir++;
    this.savesInAirPerLine.set(id, (this.savesInAirPerLine.get(id) ?? 0) + 1);
    this.emit();
    setQuantity(id, quantity).then(
      (answer) => {
        this.saveSettled(id);
        const patch = this.patches.get(id);
        if (!patch || patch.seq < seq) {
          this.patches.set(id, {
            quantity: answer && typeof answer.quantity === 'number' ? answer.quantity : quantity,
            seq,
            lastFetchAtAccept: this.fetchCounter,
          });
        }
        const fetchId = this.read();
        const override = this.overrides.get(id);
        // the latest choice holds until a read started after every accepted save of its line arrives
        if (override && (override.seq === seq || override.waitFetch !== null)) override.waitFetch = fetchId;
        this.settle();
        this.emit();
      },
      (error: unknown) => {
        this.saveSettled(id);
        this.failure = `could not save: ${messageOf(error)}`;
        const override = this.overrides.get(id);
        if (override && override.seq === seq) this.overrides.delete(id);
        this.settle();
        this.emit();
      },
    );
  }

  private saveSettled(id: number): void {
    this.savesInAir--;
    const left = (this.savesInAirPerLine.get(id) ?? 1) - 1;
    if (left > 0) this.savesInAirPerLine.set(id, left);
    else this.savesInAirPerLine.delete(id);
  }

  /** drops the choices whose save was accepted and whose following read has arrived */
  private settle(): void {
    for (const [id, override] of this.overrides) {
      if (
        override.waitFetch !== null &&
        override.waitFetch <= this.lastAppliedFetch &&
        !this.savesInAirPerLine.has(id)
      ) {
        this.overrides.delete(id);
      }
    }
  }

  private read(): number {
    const fetchId = ++this.fetchCounter;
    this.fetchesInAir++;
    this.emit();
    fetchCart().then(
      (cart) => {
        this.fetchesInAir--;
        if (fetchId > this.lastAppliedFetch) {
          this.lastAppliedFetch = fetchId;
          this.serverLines = cart;
          this.loadError = null;
          for (const [id, patch] of this.patches) {
            // a read started after the accepted save knows of it
            if (fetchId > patch.lastFetchAtAccept) this.patches.delete(id);
          }
          this.settle();
        }
        this.emit();
      },
      (error: unknown) => {
        this.fetchesInAir--;
        if (this.serverLines === null) {
          this.loadError = messageOf(error);
        } else {
          this.failure = `could not refresh: ${messageOf(error)}`;
          // a choice waiting for this read was accepted: its patch keeps showing it
          for (const [id, override] of this.overrides) {
            if (override.waitFetch === fetchId && !this.savesInAirPerLine.has(id)) this.overrides.delete(id);
          }
        }
        this.emit();
      },
    );
    return fetchId;
  }

  private emit(): void {
    let phase: Snapshot['phase'];
    if (this.serverLines !== null) phase = 'ready';
    else if (this.fetchesInAir > 0 || this.loadError === null) phase = 'loading';
    else phase = 'error';
    const lines = (this.serverLines ?? [])
      .map((line) => ({ ...line, quantity: this.shownQuantity(line) }))
      .filter((line) => line.quantity > 0);
    this.snapshot = {
      phase,
      loadError: this.loadError ?? '',
      lines,
      status: this.savesInAir > 0 ? 'saving' : this.failure,
    };
    for (const listener of this.listeners) listener();
  }
}
