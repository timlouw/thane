import { Component, ElementRef, computed, signal, viewChildren } from '@angular/core';

import { fetchProduct, fetchProducts } from '../api.js';
import type { Category, Product, ProductDetail } from '../api.js';

type ListState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; products: Product[] };

type DetailState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; product: ProductDetail };

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

@Component({
  selector: 'app-root',
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  protected readonly categories: readonly Category[] = ['all', 'mugs', 'shirts'];
  protected readonly category = signal<Category>('all');
  protected readonly list = signal<ListState>({ status: 'loading' });
  protected readonly selectedId = signal<number | null>(null);
  protected readonly detail = signal<DetailState>({ status: 'loading' });

  protected readonly products = computed(() => {
    const list = this.list();
    return list.status === 'ready' ? list.products : [];
  });
  protected readonly count = computed(() => {
    const count = this.products().length;
    return count === 1 ? '1 product' : `${count} products`;
  });

  private readonly categoryButtons = viewChildren<ElementRef<HTMLButtonElement>>('categoryButton');

  // Only the answer to the latest request of each kind may be applied.
  private listRequest = 0;
  private detailRequest = 0;

  constructor() {
    void this.loadList();
  }

  protected price(value: number): string {
    return `R${value.toFixed(2)}`;
  }

  protected chooseCategory(category: Category): void {
    if (category === this.category()) return;
    this.category.set(category);
    void this.loadList();
  }

  protected retryList(): void {
    // The retry button is about to disappear, so keep keyboard focus in the page.
    this.categoryButtons()[this.categories.indexOf(this.category())]?.nativeElement.focus();
    void this.loadList();
  }

  protected select(id: number): void {
    if (id === this.selectedId()) return;
    this.selectedId.set(id);
    void this.loadDetail(id);
  }

  protected retryDetail(): void {
    const id = this.selectedId();
    if (id !== null) void this.loadDetail(id);
  }

  private async loadList(): Promise<void> {
    const request = ++this.listRequest;
    this.list.set({ status: 'loading' });
    try {
      const products = await fetchProducts(this.category());
      if (request !== this.listRequest) return;
      this.list.set({ status: 'ready', products });
      if (!products.some((product) => product.id === this.selectedId())) {
        this.selectedId.set(null);
        this.detailRequest++;
      }
    } catch (error) {
      if (request !== this.listRequest) return;
      this.list.set({ status: 'error', message: messageOf(error) });
    }
  }

  private async loadDetail(id: number): Promise<void> {
    const request = ++this.detailRequest;
    this.detail.set({ status: 'loading' });
    try {
      const product = await fetchProduct(id);
      if (request !== this.detailRequest) return;
      this.detail.set(
        product
          ? { status: 'ready', product }
          : { status: 'error', message: `product #${id} not found` },
      );
    } catch (error) {
      if (request !== this.detailRequest) return;
      this.detail.set({ status: 'error', message: messageOf(error) });
    }
  }
}
