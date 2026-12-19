import { Component, computed, signal } from '@angular/core';
import { fetchCart, setQuantity } from '../api.js';

type Line = { id: number; title: string; price: number; quantity: number };
type Choice = { quantity: number; inflight: number; waitFor: number | null };

const money = (n: number): string => 'R' + n.toFixed(2);
const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

@Component({
  selector: 'app-root',
  template: `
    <div data-testid="cart">
      @if (server() === null) {
        @if (loadError() !== null) {
          <span>cart error: {{ loadError() }}</span>
          <button type="button" data-testid="retry-cart" (click)="load()">Retry</button>
        } @else {
          <span>loading cart</span>
        }
      } @else if (lines().length === 0) {
        <span>cart is empty</span>
      } @else {
        <ul>
          @for (line of lines(); track line.id) {
            <li>
              <span data-testid="line">{{ line.title }} x{{ line.quantity }} {{ price(line.price * line.quantity) }}</span>
              <button type="button" data-testid="more" aria-label="more" (click)="change(line.id, 1)">+</button>
              <button type="button" data-testid="less" aria-label="less" (click)="change(line.id, -1)">-</button>
            </li>
          }
        </ul>
      }
    </div>
    <button type="button" data-testid="refresh" (click)="refresh()">Refresh</button>
    <p data-testid="status">{{ status() }}</p>
    <p data-testid="total">Total: {{ price(total()) }}</p>
    <p data-testid="count">{{ count() }} {{ count() === 1 ? 'item' : 'items' }}</p>
  `,
})
export class App {
  protected readonly server = signal<Line[] | null>(null);
  protected readonly loadError = signal<string | null>(null);
  private readonly choices = signal<Record<number, Choice>>({});
  private readonly saving = signal(0);
  private readonly failure = signal('');

  private started = 0;
  private applied = 0;

  protected readonly lines = computed(() => {
    const choices = this.choices();
    return (this.server() ?? [])
      .map((l) => ({ ...l, quantity: choices[l.id]?.quantity ?? l.quantity }))
      .filter((l) => l.quantity > 0);
  });
  protected readonly total = computed(() => this.lines().reduce((s, l) => s + l.price * l.quantity, 0));
  protected readonly count = computed(() => this.lines().reduce((s, l) => s + l.quantity, 0));
  protected readonly status = computed(() => (this.saving() > 0 ? 'saving' : this.failure()));

  constructor() {
    this.load();
  }

  protected price(n: number): string {
    return money(n);
  }

  protected load(): void {
    this.loadError.set(null);
    void this.read(true);
  }

  protected refresh(): void {
    if (this.server() === null) {
      this.load();
      return;
    }
    this.failure.set('');
    void this.read(false);
  }

  /** starts a read of the cart; returns its sequence number */
  private read(initial: boolean): Promise<void> {
    const seq = ++this.started;
    return this.readSeq(seq, initial);
  }

  private async readSeq(seq: number, initial: boolean): Promise<void> {
    try {
      const cart = await fetchCart();
      if (seq > this.applied) {
        this.applied = seq;
        this.server.set(cart);
        this.loadError.set(null);
      }
      this.release((c) => c.waitFor !== null && c.waitFor <= seq);
    } catch (e) {
      if (this.server() === null || initial) {
        if (this.server() === null) this.loadError.set(message(e));
      } else {
        this.failure.set('could not refresh: ' + message(e));
      }
      // the accepted values of lines waiting for this read stand in for it
      const choices = this.choices();
      const done = Object.entries(choices).filter(([, c]) => c.waitFor === seq && c.inflight === 0);
      if (done.length > 0 && this.server() !== null) {
        this.server.update((s) =>
          (s ?? []).map((l) => {
            const hit = done.find(([id]) => Number(id) === l.id);
            return hit ? { ...l, quantity: hit[1].quantity } : l;
          }),
        );
      }
      this.release((c) => c.waitFor === seq && c.inflight === 0);
    }
  }

  private release(test: (c: Choice) => boolean): void {
    this.choices.update((all) => {
      const next: Record<number, Choice> = {};
      for (const [id, c] of Object.entries(all)) {
        if (!(c.inflight === 0 && test(c))) next[Number(id)] = c;
      }
      return next;
    });
  }

  protected change(id: number, delta: number): void {
    const line = this.lines().find((l) => l.id === id);
    if (!line) return;
    const quantity = Math.max(0, line.quantity + delta);
    this.failure.set('');
    this.choices.update((all) => {
      const old = all[id];
      return { ...all, [id]: { quantity, inflight: (old?.inflight ?? 0) + 1, waitFor: old?.waitFor ?? null } };
    });
    this.saving.update((n) => n + 1);
    void this.save(id, quantity);
  }

  private async save(id: number, quantity: number): Promise<void> {
    let ok = false;
    try {
      await setQuantity(id, quantity);
      ok = true;
    } catch (e) {
      this.failure.set('could not save: ' + message(e));
    }
    this.saving.update((n) => n - 1);
    const seq = ok ? ++this.started : 0;
    this.choices.update((all) => {
      const c = all[id];
      if (!c) return all;
      const inflight = c.inflight - 1;
      if (!ok && inflight === 0 && c.waitFor === null) {
        const { [id]: _gone, ...rest } = all;
        return rest;
      }
      return { ...all, [id]: { ...c, inflight, waitFor: ok ? seq : c.waitFor } };
    });
    if (ok) {
      this.failure.set('');
      await this.readSeq(seq, false);
    }
  }
}
