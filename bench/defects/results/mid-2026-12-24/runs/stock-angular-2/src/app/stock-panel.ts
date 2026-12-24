import { Component, DestroyRef, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { watchStock } from '../api.js';
import type { Product } from '../api.js';

/**
 * The live stock of one product. An instance belongs to a single product for its whole life,
 * so picking another product creates a new one and nothing carries over.
 */
@Component({
  selector: 'app-stock-panel',
  template: `
    <h2>watching {{ product().title }}</h2>
    <p data-testid="stock">
      stock: {{ stock() === null ? '…' : stock() === 0 ? 'sold out' : stock() }}
    </p>
    <p data-testid="updates">{{ updates() }} {{ updates() === 1 ? 'update' : 'updates' }}</p>
    <div role="status">
      @if (low()) {
        <p class="badge" data-testid="badge">low stock</p>
      }
    </div>
    <button type="button" data-testid="pause" (click)="toggle()">
      {{ paused() ? 'resume' : 'pause' }}
    </button>
    <button type="button" data-testid="close" (click)="closed.emit()">close</button>
  `,
  styles: `
    .badge {
      display: inline-block;
      padding: 0.25rem 0.5rem;
      background: #fff3cd;
      color: #5c3c00;
      font-weight: bold;
    }
  `,
})
export class StockPanel implements OnInit {
  readonly product = input.required<Product>();
  readonly closed = output<void>();

  protected readonly stock = signal<number | null>(null);
  protected readonly updates = signal(0);
  protected readonly paused = signal(false);
  protected readonly low = computed(() => {
    const stock = this.stock();
    return stock !== null && stock >= 1 && stock <= 3;
  });

  private stopFeed: (() => void) | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stop());
  }

  ngOnInit(): void {
    this.start();
  }

  protected toggle(): void {
    if (this.paused()) {
      this.start();
    } else {
      this.stop();
    }
    this.paused.update((paused) => !paused);
  }

  private start(): void {
    this.stopFeed = watchStock(this.product().id, (stock) => {
      this.stock.set(stock);
      this.updates.update((count) => count + 1);
    });
  }

  private stop(): void {
    this.stopFeed?.();
    this.stopFeed = null;
  }
}
