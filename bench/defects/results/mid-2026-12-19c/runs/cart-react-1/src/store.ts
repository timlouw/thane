import { fetchCart, setQuantity } from './api.js';
import type { CartLine } from './api.js';

type Override = { value: number; inflight: number; minSeq: number };

export type Snapshot = {
  data: CartLine[] | null;
  loadError: string | null;
  lines: CartLine[];
  saving: boolean;
  message: string;
};

export class CartStore {
  private data: CartLine[] | null = null;
  private loadError: string | null = null;
  private overrides = new Map<number, Override>();
  private failure = '';
  private seq = 0;
  private applied = 0;
  private started = false;
  private listeners = new Set<() => void>();
  private snap: Snapshot;

  constructor() {
    this.snap = this.build();
  }

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };

  getSnapshot = () => this.snap;

  private build(): Snapshot {
    const lines: CartLine[] = [];
    for (const l of this.data ?? []) {
      const o = this.overrides.get(l.id);
      const quantity = o ? o.value : l.quantity;
      if (quantity > 0) lines.push({ ...l, quantity });
    }
    let inflight = 0;
    for (const o of this.overrides.values()) inflight += o.inflight;
    return {
      data: this.data,
      loadError: this.loadError,
      lines,
      saving: inflight > 0,
      message: this.failure,
    };
  }

  private emit() {
    this.snap = this.build();
    for (const l of [...this.listeners]) l();
  }

  start() {
    if (this.started) return;
    this.started = true;
    this.refresh();
  }

  refresh = (): number => {
    const s = ++this.seq;
    this.failure = '';
    if (this.data === null) this.loadError = null;
    this.emit();
    fetchCart().then(
      (cart) => {
        if (s > this.applied) {
          this.applied = s;
          this.data = cart;
          this.loadError = null;
          for (const [id, o] of [...this.overrides]) {
            if (o.inflight === 0 && s >= o.minSeq) this.overrides.delete(id);
          }
        }
        this.emit();
      },
      (e: unknown) => {
        const m = e instanceof Error ? e.message : String(e);
        if (this.data === null) this.loadError = m;
        else this.failure = 'could not refresh: ' + m;
        this.emit();
      },
    );
    return s;
  };

  change(id: number, delta: number) {
    const line = this.snap.lines.find((l) => l.id === id);
    if (!line) return;
    const quantity = Math.max(0, line.quantity + delta);
    const prev = this.overrides.get(id);
    const o: Override = { value: quantity, inflight: (prev?.inflight ?? 0) + 1, minSeq: prev?.minSeq ?? 0 };
    this.overrides.set(id, o);
    this.failure = '';
    this.emit();
    setQuantity(id, quantity).then(
      () => {
        const cur = this.overrides.get(id);
        if (!cur) return;
        cur.inflight--;
        this.failure = '';
        cur.minSeq = this.refresh();
      },
      (e: unknown) => {
        const cur = this.overrides.get(id);
        if (!cur) return;
        cur.inflight--;
        if (cur.inflight === 0) this.overrides.delete(id);
        this.failure = 'could not save: ' + (e instanceof Error ? e.message : String(e));
        this.emit();
      },
    );
  }
}
