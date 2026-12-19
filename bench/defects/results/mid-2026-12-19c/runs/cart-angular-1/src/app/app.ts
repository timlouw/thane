import { Component, computed, signal } from '@angular/core';
import { fetchCart, setQuantity } from '../api.js';

interface Line {
  id: number;
  title: string;
  price: number;
  quantity: number;
}

@Component({
  selector: 'app-root',
  template: `
    <div data-testid="cart">
      @if (!loaded()) {
        @if (loadError() !== null) {
          <p>cart error: {{ loadError() }}</p>
          <button type="button" data-testid="retry-cart" (click)="load()">Retry</button>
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
    <button type="button" data-testid="refresh" (click)="load()">Refresh</button>
  `,
})
export class App {
  private readonly base = signal<Line[]>([]);
  protected readonly loaded = signal(false);
  protected readonly loadError = signal<string | null>(null);
  private readonly overrides = signal<Record<number, number>>({});
  private readonly busy = new Map<number, number>();
  private readonly saving = signal(0);
  private readonly failure = signal('');
  private seq = 0;
  private applied = 0;

  protected readonly lines = computed(() => {
    const o = this.overrides();
    return this.base()
      .map((l) => (l.id in o ? { ...l, quantity: o[l.id] } : l))
      .filter((l) => l.quantity > 0);
  });
  protected readonly total = computed(() => this.lines().reduce((s, l) => s + l.price * l.quantity, 0));
  protected readonly count = computed(() => this.lines().reduce((s, l) => s + l.quantity, 0));
  protected readonly status = computed(() => (this.saving() > 0 ? 'saving' : this.failure()));

  constructor() {
    this.load();
  }

  protected money(n: number): string {
    return 'R' + n.toFixed(2);
  }

  private fetchNow(): Promise<boolean> {
    const mine = ++this.seq;
    this.failure.set('');
    return fetchCart().then(
      (rows) => {
        if (mine > this.applied) {
          this.applied = mine;
          this.base.set(rows.map((r) => ({ ...r })));
        }
        this.loaded.set(true);
        this.loadError.set(null);
        return true;
      },
      (e: unknown) => {
        const msg = e instanceof Error ? e.message : String(e);
        if (!this.loaded()) {
          this.loadError.set(msg);
        } else {
          this.failure.set('could not refresh: ' + msg);
        }
        return false;
      },
    );
  }

  protected load(): void {
    if (!this.loaded()) {
      this.loadError.set(null);
    }
    void this.fetchNow();
  }

  private release(id: number): void {
    const n = (this.busy.get(id) ?? 1) - 1;
    if (n <= 0) {
      this.busy.delete(id);
      this.overrides.update((o) => {
        const c = { ...o };
        delete c[id];
        return c;
      });
    } else {
      this.busy.set(id, n);
    }
  }

  protected change(line: Line, delta: number): void {
    const quantity = Math.max(0, line.quantity + delta);
    const id = line.id;
    this.failure.set('');
    this.overrides.update((o) => ({ ...o, [id]: quantity }));
    this.busy.set(id, (this.busy.get(id) ?? 0) + 1);
    this.saving.update((n) => n + 1);
    setQuantity(id, quantity).then(
      () => {
        this.saving.update((n) => n - 1);
        void this.fetchNow().then(() => this.release(id));
      },
      (e: unknown) => {
        this.saving.update((n) => n - 1);
        this.release(id);
        this.failure.set('could not save: ' + (e instanceof Error ? e.message : String(e)));
      },
    );
  }
}
