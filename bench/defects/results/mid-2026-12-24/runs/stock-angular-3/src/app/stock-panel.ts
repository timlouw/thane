import { Component, DestroyRef, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { Product, watchStock } from '../api.js';

/**
 * The live stock of one product. The parent makes a new instance for each product picked,
 * so figures, the update count and the pause state never carry over between products.
 */
@Component({
  selector: 'app-stock-panel',
  template: `
    <h2>watching {{ product().title }}</h2>
    <div role="status">
      <p data-testid="stock">stock: {{ stockText() }}</p>
      @if (low()) {
        <p class="badge" data-testid="badge">low stock</p>
      }
    </div>
    <p data-testid="updates">{{ updates() }} {{ updates() === 1 ? 'update' : 'updates' }}</p>
    <button type="button" data-testid="pause" (click)="togglePause()">
      {{ paused() ? 'resume' : 'pause' }}
    </button>
    <button type="button" data-testid="close" (click)="closed.emit()">close</button>
  `,
  styles: `
    .badge {
      color: #8a1c00;
      font-weight: bold;
    }
  `,
})
export class StockPanel implements OnInit {
  readonly product = input.required<Product>();
  readonly closed = output<void>();

  protected readonly paused = signal(false);
  protected readonly updates = signal(0);
  private readonly stock = signal<number | null>(null);

  protected readonly stockText = computed(() => {
    const stock = this.stock();
    if (stock === null) return '…';
    return stock === 0 ? 'sold out' : String(stock);
  });
  protected readonly low = computed(() => {
    const stock = this.stock();
    return stock !== null && stock >= 1 && stock <= 3;
  });

  private closeFeed: (() => void) | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stop());
  }

  ngOnInit(): void {
    this.start();
  }

  protected togglePause(): void {
    if (this.paused()) {
      this.start();
    } else {
      this.stop();
    }
    this.paused.update((paused) => !paused);
  }

  private start(): void {
    this.closeFeed = watchStock(this.product().id, (stock) => {
      this.stock.set(stock);
      this.updates.update((count) => count + 1);
    });
  }

  private stop(): void {
    this.closeFeed?.();
    this.closeFeed = null;
  }
}
