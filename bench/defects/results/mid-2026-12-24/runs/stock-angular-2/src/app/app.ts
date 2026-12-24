import { Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { fetchProducts } from '../api.js';
import type { Product } from '../api.js';
import { StockPanel } from './stock-panel';

type Products =
  | { status: 'loading' }
  | { status: 'loaded'; items: Product[] }
  | { status: 'error'; message: string };

@Component({
  selector: 'app-root',
  imports: [StockPanel],
  template: `
    <main>
      <h1>Live stock</h1>

      <section #list data-testid="products" aria-label="Products" tabindex="-1">
        @let state = products();
        @switch (state.status) {
          @case ('loading') {
            <p role="status">loading products</p>
          }
          @case ('error') {
            <p role="alert">products error: {{ state.message }}</p>
            <button type="button" data-testid="retry-products" (click)="retry()">retry</button>
          }
          @case ('loaded') {
            <ul>
              @for (product of state.items; track product.id) {
                <li>
                  <button
                    type="button"
                    data-testid="product"
                    [attr.aria-current]="picked()?.id === product.id ? 'true' : null"
                    (click)="picked.set(product)"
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
        @for (product of picked() ? [picked()!] : []; track product.id) {
          <app-stock-panel [product]="product" (closed)="close()" />
        } @empty {
          <p>pick a product</p>
        }
      </section>
    </main>
  `,
  styles: `
    button[aria-current='true'] {
      font-weight: bold;
    }
  `,
})
export class App {
  protected readonly products = signal<Products>({ status: 'loading' });
  protected readonly picked = signal<Product | null>(null);

  private readonly list = viewChild.required<ElementRef<HTMLElement>>('list');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    void this.load();
  }

  protected retry(): void {
    // The retry button is about to go: keep the focus on the list.
    this.list().nativeElement.focus();
    void this.load();
  }

  protected close(): void {
    // The close button is about to go: give the focus back to the product it belonged to.
    this.host.nativeElement.querySelector<HTMLElement>('[aria-current="true"]')?.focus();
    this.picked.set(null);
  }

  private async load(): Promise<void> {
    this.products.set({ status: 'loading' });
    try {
      this.products.set({ status: 'loaded', items: await fetchProducts() });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.products.set({ status: 'error', message });
    }
  }
}
