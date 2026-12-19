import { Component, computed, signal } from '@angular/core';
import { fetchProducts, watchStock } from '../api.js';

type Product = { id: number; title: string };

@Component({
  selector: 'app-root',
  template: `
    <section data-testid="products">
      @if (loading()) {
        <p>loading products</p>
      } @else if (error() !== null) {
        <p>products error: {{ error() }}</p>
        <button type="button" data-testid="retry-products" (click)="load()">retry</button>
      } @else {
        @for (p of products(); track p.id) {
          <div data-testid="product" role="button" tabindex="0" (click)="pick(p)" (keydown.enter)="pick(p)">{{ p.title }}</div>
        }
      }
    </section>
    <section data-testid="panel">
      @if (selected(); as p) {
        <p>watching {{ p.title }}</p>
        <p data-testid="stock">stock: {{ stockText() }}</p>
        <p data-testid="updates">{{ updates() }} {{ updates() === 1 ? 'update' : 'updates' }}</p>
        @if (low()) {
          <span data-testid="badge">low stock</span>
        }
        <button type="button" data-testid="pause" (click)="togglePause()">{{ paused() ? 'resume' : 'pause' }}</button>
        <button type="button" data-testid="close" (click)="close()">close</button>
      } @else {
        <p>pick a product</p>
      }
    </section>
  `,
})
export class App {
  protected readonly products = signal<Product[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly selected = signal<Product | null>(null);
  protected readonly stock = signal<number | null>(null);
  protected readonly updates = signal(0);
  protected readonly paused = signal(false);
  protected readonly stockText = computed(() => {
    const s = this.stock();
    return s === null ? '…' : s === 0 ? 'sold out' : String(s);
  });
  protected readonly low = computed(() => {
    const s = this.stock();
    return s !== null && s >= 1 && s <= 3;
  });

  private loadId = 0;
  private feedId = 0;
  private stop: (() => void) | null = null;

  constructor() {
    this.load();
  }

  protected load(): void {
    const id = ++this.loadId;
    this.loading.set(true);
    this.error.set(null);
    fetchProducts().then(
      (list) => {
        if (id !== this.loadId) return;
        this.products.set(list);
        this.loading.set(false);
      },
      (e: unknown) => {
        if (id !== this.loadId) return;
        this.error.set(e instanceof Error ? e.message : String(e));
        this.loading.set(false);
      },
    );
  }

  private closeFeed(): void {
    this.feedId++;
    this.stop?.();
    this.stop = null;
  }

  private openFeed(p: Product): void {
    this.closeFeed();
    const id = this.feedId;
    this.stop = watchStock(p.id, (n) => {
      if (id !== this.feedId) return;
      this.stock.set(n);
      this.updates.update((u) => u + 1);
    });
  }

  protected pick(p: Product): void {
    if (this.selected()?.id === p.id) return;
    this.selected.set(p);
    this.stock.set(null);
    this.updates.set(0);
    this.paused.set(false);
    this.openFeed(p);
  }

  protected close(): void {
    this.closeFeed();
    this.selected.set(null);
    this.stock.set(null);
    this.updates.set(0);
    this.paused.set(false);
  }

  protected togglePause(): void {
    const p = this.selected();
    if (!p) return;
    if (this.paused()) {
      this.paused.set(false);
      this.openFeed(p);
    } else {
      this.paused.set(true);
      this.closeFeed();
    }
  }
}
