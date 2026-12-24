import {
  Component,
  ElementRef,
  computed,
  linkedSignal,
  resource,
  signal,
  viewChild,
} from '@angular/core';
import { fetchProduct, fetchProducts } from '../api.js';
import type { Category, Product } from '../api.js';

@Component({
  selector: 'app-root',
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  protected readonly categories: readonly { id: Category; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'mugs', label: 'Mugs' },
    { id: 'shirts', label: 'Shirts' },
  ];

  private readonly listHeading = viewChild.required<ElementRef<HTMLElement>>('listHeading');

  protected readonly category = signal<Category>('all');
  // A new attempt number makes a new request, even while one for the same key is still in the air.
  private readonly listAttempt = signal(0);
  private readonly detailAttempt = signal(0);

  // A resource only ever takes the answer of its latest request.
  protected readonly list = resource({
    params: () => ({ category: this.category(), attempt: this.listAttempt() }),
    loader: ({ params }) => fetchProducts(params.category),
  });

  /** The rows the list shows now, or undefined while it is loading or has failed. */
  private readonly shownRows = computed<Product[] | undefined>(() =>
    this.list.isLoading() || this.list.error() ? undefined : this.list.value(),
  );

  protected readonly rows = computed(() => this.shownRows() ?? []);

  /** Kept while the list shows no answer; dropped when an answer does not contain it. */
  protected readonly selectedId = linkedSignal<Product[] | undefined, number | null>({
    source: this.shownRows,
    computation: (rows, previous) => {
      const id = previous?.value ?? null;
      return rows && !rows.some((product) => product.id === id) ? null : id;
    },
  });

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
    this.listAttempt.update((attempt) => attempt + 1);
    // The retry button is about to be removed, so keep the keyboard focus nearby.
    this.listHeading().nativeElement.focus();
  }

  protected retryDetail(): void {
    this.detailAttempt.update((attempt) => attempt + 1);
  }
}
