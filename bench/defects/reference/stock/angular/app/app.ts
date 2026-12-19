// The reference stock watcher in Angular 22: signals, resource() for the products, and an effect for the feed.
// The effect reads the product picked and the pause: its cleanup closes the feed before the effect runs again and
// when the component goes, so a feed is open exactly while the panel shows its product and is not paused.
import { Component, computed, effect, resource, signal } from '@angular/core';
import { type Product, fetchProducts, watchStock } from '../api.js';

@Component({
  selector: 'app-root',
  template: `
    <section data-testid="products">
      @if (products.isLoading()) {
        <p>loading products</p>
      } @else if (products.error(); as error) {
        <p>
          products error: {{ error.message }}
          <button data-testid="retry-products" (click)="products.reload()">retry</button>
        </p>
      } @else if (products.hasValue()) {
        <ul>
          @for (product of products.value(); track product.id) {
            <li data-testid="product" (click)="pick(product)">{{ product.title }}</li>
          }
        </ul>
      }
    </section>
    <section data-testid="panel">
      @if (picked(); as product) {
        <h2>watching {{ product.title }}</h2>
        <p data-testid="stock">stock: {{ stockText() }}</p>
        <p data-testid="updates">{{ updates() === 1 ? '1 update' : updates() + ' updates' }}</p>
        @if (low()) {
          <p data-testid="badge">low stock</p>
        }
        <button data-testid="pause" (click)="paused.set(!paused())">{{ paused() ? 'resume' : 'pause' }}</button>
        <button data-testid="close" (click)="picked.set(null)">close</button>
      } @else {
        <p>pick a product</p>
      }
    </section>
  `,
})
export class App {
  protected readonly products = resource({ loader: () => fetchProducts() });
  protected readonly picked = signal<Product | null>(null);
  protected readonly paused = signal(false);
  private readonly stock = signal<number | null>(null);
  protected readonly updates = signal(0);
  protected readonly stockText = computed(() => {
    const stock = this.stock();
    return stock === null ? '…' : stock === 0 ? 'sold out' : String(stock);
  });
  protected readonly low = computed(() => {
    const stock = this.stock();
    return stock !== null && stock >= 1 && stock <= 3;
  });

  constructor() {
    effect((onCleanup) => {
      const product = this.picked();
      if (product === null || this.paused()) return;
      const close = watchStock(product.id, (figure) => {
        // a figure of a feed that is closing belongs to the product before
        if (this.picked()?.id !== product.id) return;
        this.stock.set(figure);
        this.updates.update((count) => count + 1);
      });
      onCleanup(close);
    });
  }

  protected pick(product: Product): void {
    if (this.picked()?.id === product.id) return;
    this.picked.set(product);
    this.paused.set(false);
    this.stock.set(null);
    this.updates.set(0);
  }
}
