import { Component, computed, inject, DestroyRef, signal } from '@angular/core';
import { fetchProducts, watchStock } from '../api.js';

type Product = { id: number; title: string };
type Products =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; items: Product[] };

@Component({
  selector: 'app-root',
  template: `
    <section data-testid="products">
      @switch (products().status) {
        @case ('loading') {
          <p>loading products</p>
        }
        @case ('error') {
          <p>products error: {{ errorMessage() }}</p>
          <button type="button" data-testid="retry-products" (click)="load()">retry</button>
        }
        @default {
          <ul>
            @for (p of items(); track p.id) {
              <li>
                <button type="button" data-testid="product" (click)="pick(p)">{{ p.title }}</button>
              </li>
            }
          </ul>
        }
      }
    </section>
    <section data-testid="panel">
      @if (picked(); as p) {
        <p>watching {{ p.title }}</p>
        <p data-testid="stock">stock: {{ stockText() }}</p>
        <p data-testid="updates">{{ updates() }} {{ updates() === 1 ? 'update' : 'updates' }}</p>
        @if (low()) {
          <p data-testid="badge">low stock</p>
        }
        <button type="button" data-testid="pause" (click)="togglePause()">
          {{ paused() ? 'resume' : 'pause' }}
        </button>
        <button type="button" data-testid="close" (click)="close()">close</button>
      } @else {
        <p>pick a product</p>
      }
    </section>
  `,
})
export class App {
  protected readonly products = signal<Products>({ status: 'loading' });
  protected readonly picked = signal<Product | null>(null);
  protected readonly paused = signal(false);
  protected readonly stock = signal<number | null>(null);
  protected readonly updates = signal(0);

  protected readonly items = computed(() => {
    const p = this.products();
    return p.status === 'ready' ? p.items : [];
  });
  protected readonly errorMessage = computed(() => {
    const p = this.products();
    return p.status === 'error' ? p.message : '';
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
  private generation = 0;
  private loadToken = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stopFeed());
    this.load();
  }

  protected load(): void {
    const token = ++this.loadToken;
    this.products.set({ status: 'loading' });
    fetchProducts().then(
      (items) => {
        if (token === this.loadToken) this.products.set({ status: 'ready', items });
      },
      (e: unknown) => {
        if (token === this.loadToken) {
          this.products.set({ status: 'error', message: e instanceof Error ? e.message : String(e) });
        }
      },
    );
  }

  private stopFeed(): void {
    this.generation++;
    this.closeFeed?.();
    this.closeFeed = null;
  }

  private startFeed(p: Product): void {
    this.stopFeed();
    const gen = this.generation;
    this.closeFeed = watchStock(p.id, (n) => {
      if (gen !== this.generation) return;
      this.stock.set(n);
      this.updates.update((u) => u + 1);
    });
  }

  protected pick(p: Product): void {
    if (this.picked()?.id === p.id) return;
    this.stopFeed();
    this.picked.set(p);
    this.paused.set(false);
    this.stock.set(null);
    this.updates.set(0);
    this.startFeed(p);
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
      this.startFeed(p);
    } else {
      this.paused.set(true);
      this.stopFeed();
    }
  }
}
