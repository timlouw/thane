import { Component, computed, signal } from '@angular/core';
import { Product, fetchProducts } from '../api.js';
import { StockPanel } from './stock-panel';

type Products =
  | { status: 'loading' }
  | { status: 'loaded'; products: Product[] }
  | { status: 'failed'; message: string };

@Component({
  selector: 'app-root',
  imports: [StockPanel],
  template: `
    <main>
      <h1>Live stock</h1>
      <section data-testid="products" aria-label="Products">
        @let state = products();
        @switch (state.status) {
          @case ('loading') {
            <p role="status">loading products</p>
          }
          @case ('failed') {
            <p role="alert">products error: {{ state.message }}</p>
            <button type="button" data-testid="retry-products" (click)="load()">retry</button>
          }
          @case ('loaded') {
            <ul>
              @for (product of state.products; track product.id) {
                <li>
                  <button
                    #row
                    type="button"
                    data-testid="product"
                    [attr.aria-pressed]="product.id === selected()?.id"
                    (click)="pick(product, row)"
                  >
                    {{ product.title }}
                  </button>
                </li>
              }
            </ul>
          }
        }
      </section>
      <section data-testid="panel" aria-label="Stock panel">
        @for (product of shown(); track product.id) {
          <app-stock-panel [product]="product" (closed)="close()" />
        } @empty {
          <p>pick a product</p>
        }
      </section>
    </main>
  `,
  styles: `
    button[aria-pressed='true'] {
      font-weight: bold;
    }
  `,
})
export class App {
  protected readonly products = signal<Products>({ status: 'loading' });
  protected readonly selected = signal<Product | null>(null);
  /** The picked product as a list of none or one, so that `track` gives each product its own panel */
  protected readonly shown = computed(() => {
    const product = this.selected();
    return product ? [product] : [];
  });

  private pickedRow: HTMLElement | null = null;

  constructor() {
    this.load();
  }

  protected load(): void {
    this.products.set({ status: 'loading' });
    fetchProducts().then(
      (products) => this.products.set({ status: 'loaded', products }),
      (error: unknown) =>
        this.products.set({
          status: 'failed',
          message: error instanceof Error ? error.message : String(error),
        }),
    );
  }

  protected pick(product: Product, row: HTMLElement): void {
    this.pickedRow = row;
    this.selected.set(product);
  }

  protected close(): void {
    this.selected.set(null);
    // The close button leaves the page with the panel: give the focus back to the row it was opened from.
    this.pickedRow?.focus();
  }
}
