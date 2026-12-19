import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { fetchProducts, watchStock } from '../api.js';

type Product = { id: number; title: string };
type Products =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; items: Product[] };

@Component({
  selector: 'app-root',
  template: `
    <div data-testid="products">
      @switch (products().kind) {
        @case ('loading') {
          <p>loading products</p>
        }
        @case ('error') {
          <p>products error: {{ errorMessage() }}</p>
          <button type="button" data-testid="retry-products" (click)="load()">retry</button>
        }
        @default {
          @for (p of items(); track p.id) {
            <button type="button" data-testid="product" (click)="pick(p)">{{ p.title }}</button>
          }
        }
      }
    </div>
    <div data-testid="panel">
      @if (picked(); as p) {
        <p>watching {{ p.title }}</p>
        <p data-testid="stock">stock: {{ stockText() }}</p>
        <p data-testid="updates">{{ updates() === 1 ? '1 update' : updates() + ' updates' }}</p>
        @if (low()) {
          <span data-testid="badge">low stock</span>
        }
        <button type="button" data-testid="pause" (click)="togglePause()">
          {{ paused() ? 'resume' : 'pause' }}
        </button>
        <button type="button" data-testid="close" (click)="close()">close</button>
      } @else {
        <p>pick a product</p>
      }
    </div>
  `,
})
export class App {
  protected readonly products = signal<Products>({ kind: 'loading' });
  protected readonly picked = signal<Product | null>(null);
  protected readonly paused = signal(false);
  protected readonly stock = signal<number | null>(null);
  protected readonly updates = signal(0);

  protected readonly items = computed(() => {
    const p = this.products();
    return p.kind === 'ready' ? p.items : [];
  });
  protected readonly errorMessage = computed(() => {
    const p = this.products();
    return p.kind === 'error' ? p.message : '';
  });
  protected readonly stockText = computed(() => {
    const s = this.stock();
    return s === null ? '…' : s === 0 ? 'sold out' : String(s);
  });
  protected readonly low = computed(() => {
    const s = this.stock();
    return s !== null && s >= 1 && s <= 3;
  });

  private closeFeed: (() => void) | null = null;
  private feedToken = 0;
  private loadToken = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stopFeed());
    this.load();
  }

  protected load(): void {
    const token = ++this.loadToken;
    this.products.set({ kind: 'loading' });
    fetchProducts().then(
      (items) => {
        if (token === this.loadToken) this.products.set({ kind: 'ready', items });
      },
      (e: unknown) => {
        if (token === this.loadToken) {
          this.products.set({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
        }
      },
    );
  }

  protected pick(p: Product): void {
    if (this.picked()?.id === p.id) return;
    this.stopFeed();
    this.picked.set(p);
    this.paused.set(false);
    this.stock.set(null);
    this.updates.set(0);
    this.startFeed(p.id);
  }

  protected close(): void {
    this.stopFeed();
    this.picked.set(null);
    this.paused.set(false);
    this.stock.set(null);
    this.updates.set(0);
  }

  protected togglePause(): void {
    const p = this.picked();
    if (!p) return;
    if (this.paused()) {
      this.paused.set(false);
      this.startFeed(p.id);
    } else {
      this.stopFeed();
      this.paused.set(true);
    }
  }

  private startFeed(id: number): void {
    const token = ++this.feedToken;
    this.closeFeed = watchStock(id, (n) => {
      if (token !== this.feedToken) return;
      this.stock.set(n);
      this.updates.update((u) => u + 1);
    });
  }

  private stopFeed(): void {
    this.feedToken++;
    this.closeFeed?.();
    this.closeFeed = null;
  }
}
