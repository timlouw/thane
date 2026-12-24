import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { fetchProducts, watchStock } from '../api.js';
import type { Product } from '../api.js';

type ProductList =
  | { status: 'loading' }
  | { status: 'loaded'; products: Product[] }
  | { status: 'error'; message: string };

@Component({
  selector: 'app-root',
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  protected readonly list = signal<ProductList>({ status: 'loading' });
  protected readonly selected = signal<Product | null>(null);
  protected readonly paused = signal(false);
  protected readonly stock = signal<number | null>(null);
  protected readonly updates = signal(0);
  protected readonly low = computed(() => {
    const stock = this.stock();
    return stock !== null && stock >= 1 && stock <= 3;
  });

  /** Closes the one open feed; null while none is open */
  private closeFeed: (() => void) | null = null;
  /** The button that opened the panel, which gets the focus back when the panel closes */
  private opener: HTMLElement | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stopWatching());
    void this.loadProducts();
  }

  protected async loadProducts(): Promise<void> {
    this.list.set({ status: 'loading' });
    try {
      this.list.set({ status: 'loaded', products: await fetchProducts() });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.list.set({ status: 'error', message });
    }
  }

  protected pick(product: Product, event: Event): void {
    this.opener = event.currentTarget as HTMLElement;
    if (this.selected()?.id === product.id) {
      return;
    }
    this.stopWatching();
    this.selected.set(product);
    this.paused.set(false);
    this.stock.set(null);
    this.updates.set(0);
    this.startWatching(product.id);
  }

  protected close(): void {
    this.stopWatching();
    this.selected.set(null);
    this.opener?.focus();
  }

  protected togglePause(product: Product): void {
    if (this.paused()) {
      this.paused.set(false);
      this.startWatching(product.id);
    } else {
      this.paused.set(true);
      this.stopWatching();
    }
  }

  private startWatching(id: number): void {
    let open = true;
    const close = watchStock(id, (stock) => {
      // A figure still on its way from a closed feed is dropped
      if (open) {
        this.stock.set(stock);
        this.updates.update((count) => count + 1);
      }
    });
    this.closeFeed = () => {
      open = false;
      close();
    };
  }

  private stopWatching(): void {
    this.closeFeed?.();
    this.closeFeed = null;
  }
}
