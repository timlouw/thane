import { Component, computed, signal } from '@angular/core';
import { fetchCart, setQuantity } from '../api.js';
import type { CartLine } from '../api.js';

@Component({
  selector: 'app-root',
  template: `
    <h1>Cart</h1>
    <button type="button" data-testid="refresh" (click)="load(false)">refresh</button>
    <div data-testid="cart">
      @if (!loaded()) {
        @if (cartError() !== null) {
          <p>cart error: {{ cartError() }}</p>
          <button type="button" data-testid="retry-cart" (click)="load(true)">retry</button>
        } @else {
          <p>loading cart</p>
        }
      } @else if (lines().length === 0) {
        <p>cart is empty</p>
      } @else {
        <ul>
          @for (line of lines(); track line.id) {
            <li>
              <span data-testid="line">{{ line.title }} x{{ line.quantity }} {{ money(line.price * line.quantity) }}</span>
              <button type="button" data-testid="more" (click)="change(line, 1)">more</button>
              <button type="button" data-testid="less" (click)="change(line, -1)">less</button>
            </li>
          }
        </ul>
      }
    </div>
    <p data-testid="status">{{ status() }}</p>
    <p data-testid="total">Total: {{ money(total()) }}</p>
    <p data-testid="count">{{ count() }} {{ count() === 1 ? 'item' : 'items' }}</p>
  `,
})
export class App {
  private readonly catalog = signal<CartLine[]>([]);
  private readonly server = signal<Map<number, number>>(new Map());
  private readonly chosen = signal<Map<number, number>>(new Map());
  private readonly inflight = new Map<number, number>();
  private readonly clearSeq = new Map<number, number>();
  private readonly savesInAir = signal(0);
  private readonly failure = signal('');
  private seq = 0;
  private applied = 0;

  protected readonly loaded = signal(false);
  protected readonly cartError = signal<string | null>(null);

  protected readonly lines = computed(() => {
    const chosen = this.chosen();
    const server = this.server();
    return this.catalog()
      .map((l) => ({ ...l, quantity: chosen.get(l.id) ?? server.get(l.id) ?? 0 }))
      .filter((l) => l.quantity > 0);
  });
  protected readonly total = computed(() =>
    this.lines().reduce((s, l) => s + l.price * l.quantity, 0),
  );
  protected readonly count = computed(() => this.lines().reduce((s, l) => s + l.quantity, 0));
  protected readonly status = computed(() => (this.savesInAir() > 0 ? 'saving' : this.failure()));

  constructor() {
    this.load(true);
  }

  protected money(n: number): string {
    return 'R' + n.toFixed(2);
  }

  protected load(initial: boolean): void {
    if (initial || !this.loaded()) {
      this.cartError.set(null);
    }
    this.failure.set('');
    this.refetch();
  }

  private refetch(): number {
    const seq = ++this.seq;
    fetchCart().then(
      (data) => {
        if (seq < this.applied) return;
        this.applied = seq;
        this.apply(data, seq);
      },
      (e: unknown) => {
        const msg = e instanceof Error ? e.message : String(e);
        if (!this.loaded()) this.cartError.set(msg);
        else this.failure.set('could not refresh: ' + msg);
      },
    );
    return seq;
  }

  private apply(data: CartLine[], seq: number): void {
    const known = new Map(this.catalog().map((l) => [l.id, l]));
    for (const l of data) known.set(l.id, { id: l.id, title: l.title, price: l.price, quantity: l.quantity });
    this.catalog.set([...known.values()]);
    this.server.set(new Map(data.map((l) => [l.id, l.quantity])));
    const chosen = new Map(this.chosen());
    for (const id of [...chosen.keys()]) {
      const cs = this.clearSeq.get(id);
      if ((this.inflight.get(id) ?? 0) === 0 && cs !== undefined && seq >= cs) {
        chosen.delete(id);
        this.clearSeq.delete(id);
      }
    }
    this.chosen.set(chosen);
    this.loaded.set(true);
    this.cartError.set(null);
  }

  protected change(line: CartLine, delta: number): void {
    const id = line.id;
    const quantity = Math.max(0, line.quantity + delta);
    this.failure.set('');
    this.clearSeq.delete(id);
    this.chosen.update((m) => new Map(m).set(id, quantity));
    this.inflight.set(id, (this.inflight.get(id) ?? 0) + 1);
    this.savesInAir.update((n) => n + 1);
    setQuantity(id, quantity).then(
      () => {
        this.done(id);
        this.failure.set('');
        const seq = this.refetch();
        if ((this.inflight.get(id) ?? 0) === 0) this.clearSeq.set(id, seq);
      },
      (e: unknown) => {
        this.done(id);
        if ((this.inflight.get(id) ?? 0) === 0) {
          this.clearSeq.delete(id);
          this.chosen.update((m) => {
            const c = new Map(m);
            c.delete(id);
            return c;
          });
        }
        this.failure.set('could not save: ' + (e instanceof Error ? e.message : String(e)));
      },
    );
  }

  private done(id: number): void {
    this.inflight.set(id, (this.inflight.get(id) ?? 1) - 1);
    this.savesInAir.update((n) => n - 1);
  }
}
