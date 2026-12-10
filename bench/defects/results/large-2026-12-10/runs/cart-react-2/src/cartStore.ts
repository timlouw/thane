import { fetchCart, setQuantity, type CartLine } from './api.js';

/** A line the user changed: what it shows until the cart read after its saves arrives. */
interface Override {
  /** the user's latest choice */
  chosen: number;
  /** the click that made that choice */
  chosenSeq: number;
  /** false once the save of the latest choice was declined */
  chosenAlive: boolean;
  /** saves of this line still in the air */
  pending: number;
  /** the quantity the server last gave in answer to a save */
  accepted?: number;
  /** fetches started before the last accepted save; a fetch numbered above this one reads the saved cart */
  mark?: number;
}

export interface ShownLine {
  id: number;
  title: string;
  price: number;
  quantity: number;
}

export interface CartView {
  phase: 'loading' | 'error' | 'ready';
  loadError: string;
  lines: ShownLine[];
  status: string;
}

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export class CartStore {
  private server: CartLine[] | null = null;
  private loadError: string | null = null;
  private loading = false;
  private readonly overrides = new Map<number, Override>();
  private fetchesStarted = 0;
  private fetchApplied = 0;
  private savesInAir = 0;
  private lastError = '';
  private clicks = 0;
  private started = false;
  private readonly listeners = new Set<() => void>();
  private view: CartView = { phase: 'loading', loadError: '', lines: [], status: '' };

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): CartView => this.view;

  /** asks for the cart the first time; calling it again does nothing */
  start = (): void => {
    if (this.started) return;
    this.started = true;
    this.fetch();
  };

  /** the refresh button and the retry button */
  refresh = (): void => {
    this.lastError = '';
    this.fetch();
  };

  more = (id: number): void => this.change(id, 1);
  less = (id: number): void => this.change(id, -1);

  private shownQuantity(line: CartLine): number {
    const o = this.overrides.get(line.id);
    if (!o) return line.quantity;
    if (o.chosenAlive) return o.chosen;
    return o.accepted ?? line.quantity;
  }

  private emit(): void {
    let phase: CartView['phase'] = 'ready';
    if (this.server === null) phase = this.loadError !== null && !this.loading ? 'error' : 'loading';
    const lines: ShownLine[] = [];
    for (const line of this.server ?? []) {
      const quantity = this.shownQuantity(line);
      if (quantity > 0) lines.push({ id: line.id, title: line.title, price: line.price, quantity });
    }
    this.view = {
      phase,
      loadError: this.loadError ?? '',
      lines,
      status: this.savesInAir > 0 ? 'saving' : this.lastError,
    };
    for (const listener of [...this.listeners]) listener();
  }

  private fetch(): void {
    const seq = ++this.fetchesStarted;
    if (this.server === null) {
      this.loading = true;
      this.loadError = null;
    }
    this.emit();
    fetchCart().then(
      (cart) => {
        if (seq <= this.fetchApplied) return; // a newer answer is already shown
        this.fetchApplied = seq;
        this.server = cart;
        this.loading = false;
        this.loadError = null;
        for (const [id, o] of this.overrides) {
          if (o.pending === 0 && o.mark !== undefined && seq > o.mark) this.overrides.delete(id);
        }
        this.emit();
      },
      (err: unknown) => {
        if (seq <= this.fetchApplied) return;
        const message = messageOf(err);
        if (this.server === null) {
          if (seq !== this.fetchesStarted) return; // a later attempt is still in the air
          this.loading = false;
          this.loadError = message;
        } else {
          this.lastError = `could not refresh: ${message}`;
        }
        this.emit();
      },
    );
  }

  private change(id: number, delta: number): void {
    const line = this.server?.find((l) => l.id === id);
    if (!line) return;
    const current = this.shownQuantity(line);
    const quantity = Math.max(0, current + delta);
    if (quantity === current) return;
    const seq = ++this.clicks;
    let o = this.overrides.get(id);
    if (!o) {
      o = { chosen: quantity, chosenSeq: seq, chosenAlive: true, pending: 0 };
      this.overrides.set(id, o);
    }
    const override = o;
    override.chosen = quantity;
    override.chosenSeq = seq;
    override.chosenAlive = true;
    override.pending++;
    this.savesInAir++;
    this.lastError = '';
    this.emit();
    setQuantity(id, quantity).then(
      (answer) => {
        this.savesInAir--;
        override.pending--;
        override.accepted = typeof answer?.quantity === 'number' ? answer.quantity : quantity;
        override.mark = this.fetchesStarted;
        this.fetch();
      },
      (err: unknown) => {
        this.savesInAir--;
        override.pending--;
        this.lastError = `could not save: ${messageOf(err)}`;
        if (override.chosenSeq === seq) override.chosenAlive = false;
        if (override.pending === 0 && override.mark === undefined) this.overrides.delete(id);
        this.emit();
      },
    );
  }
}
