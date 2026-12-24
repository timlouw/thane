import { Component, ElementRef, computed, linkedSignal, resource, signal, viewChild } from '@angular/core';
import { fetchProduct, fetchProducts } from '../api.js';
import type { Category, Product } from '../api.js';

@Component({
  selector: 'app-root',
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  protected readonly categories: readonly Category[] = ['all', 'mugs', 'shirts'];
  protected readonly category = signal<Category>('all');

  private readonly listSection = viewChild.required<ElementRef<HTMLElement>>('listSection');

  // A change of params drops the value held and ignores the answer to the earlier request.
  // `attempt` makes a retry a change of params, so it asks again even while a request is in the air.
  private readonly listAttempt = signal(0);
  protected readonly list = resource({
    params: () => ({ category: this.category(), attempt: this.listAttempt() }),
    loader: ({ params }) => fetchProducts(params.category),
  });

  /** The rows shown now: none while the list is loading or has failed. */
  protected readonly products = computed(() => (this.list.hasValue() ? this.list.value() : []));
  protected readonly count = computed(() => {
    const n = this.products().length;
    return n === 1 ? '1 product' : `${n} products`;
  });

  /** Cleared when rows arrive without the selected product; kept while there are no rows to judge by. */
  protected readonly selectedId = linkedSignal<Product[] | undefined, number | null>({
    source: () => (this.list.hasValue() ? this.list.value() : undefined),
    computation: (rows, previous) => {
      const id = previous?.value ?? null;
      return rows && !rows.some((product) => product.id === id) ? null : id;
    },
  });

  private readonly detailAttempt = signal(0);
  protected readonly detail = resource({
    params: () => {
      const id = this.selectedId();
      return id === null ? undefined : { id, attempt: this.detailAttempt() };
    },
    loader: ({ params }) => fetchProduct(params.id),
  });

  protected price(value: number): string {
    return `R${value.toFixed(2)}`;
  }

  protected retryList(): void {
    this.listAttempt.update((n) => n + 1);
    // The retry button goes away, so keep the focus in the list.
    this.listSection().nativeElement.focus();
  }

  protected retryDetail(): void {
    this.detailAttempt.update((n) => n + 1);
  }
}
