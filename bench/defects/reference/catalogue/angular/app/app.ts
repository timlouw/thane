// The reference catalogue in Angular 22: signals and resource(). The list and the detail are resources of what
// they ask for (the category, the product selected), so a new request drops the answer of the one before. The
// selection is a linkedSignal of the rows shown: it keeps the user's choice while the rows have it, and while the
// list loads or has failed.
import { Component, computed, linkedSignal, resource, signal } from '@angular/core';
import { type Category, type Product, fetchProduct, fetchProducts } from '../api.js';

@Component({
  selector: 'app-root',
  template: `
    <nav>
      @for (name of categories; track name) {
        <button [attr.data-testid]="'category-' + name" (click)="category.set(name)">{{ name }}</button>
      }
    </nav>
    <p data-testid="count">{{ rows().length === 1 ? '1 product' : rows().length + ' products' }}</p>
    <section data-testid="list">
      @if (list.isLoading()) {
        <p>loading {{ category() }}</p>
      } @else if (list.error(); as error) {
        <p>
          list error: {{ error.message }}
          <button data-testid="retry-list" (click)="list.reload()">retry</button>
        </p>
      } @else if (list.hasValue()) {
        @if (list.value().length === 0) {
          <p>no products</p>
        }
        <ul>
          @for (product of list.value(); track product.id) {
            <li
              data-testid="product"
              [attr.aria-current]="product.id === selected() ? 'true' : null"
              (click)="selected.set(product.id)"
            >
              {{ product.title }} {{ price(product.price) }}
            </li>
          }
        </ul>
      }
    </section>
    <section data-testid="detail">
      @let id = selected();
      @if (id !== null) {
        @if (detail.isLoading()) {
          <p>loading #{{ id }}</p>
        } @else if (detail.error(); as error) {
          <p>detail error: {{ error.message }}</p>
        } @else if (detail.hasValue()) {
          @if (detail.value(); as product) {
            <h2>{{ product.title }}</h2>
            <p>{{ price(product.price) }}</p>
            <p>{{ product.description }}</p>
          } @else {
            <p>detail error: product #{{ id }} not found</p>
          }
        }
        <button data-testid="retry-detail" (click)="detail.reload()">retry</button>
      } @else {
        <p>select a product</p>
      }
    </section>
  `,
})
export class App {
  protected readonly categories: Category[] = ['all', 'mugs', 'shirts'];
  protected readonly category = signal<Category>('all');
  protected readonly list = resource({
    params: () => this.category(),
    loader: ({ params }) => fetchProducts(params),
  });
  /** The rows the list shows now: none while it loads or has failed */
  private readonly shown = computed<Product[] | undefined>(() =>
    !this.list.isLoading() && this.list.hasValue() ? this.list.value() : undefined,
  );
  protected readonly rows = computed(() => this.shown() ?? []);

  /** The selection follows the list: a product the rows shown do not have is no longer selected */
  protected readonly selected = linkedSignal<Product[] | undefined, number | null>({
    source: this.shown,
    computation: (rows, previous) => {
      const id = previous?.value ?? null;
      return rows === undefined || rows.some((product) => product.id === id) ? id : null;
    },
  });
  protected readonly detail = resource({
    params: () => this.selected() ?? undefined,
    loader: ({ params }) => fetchProduct(params),
  });

  protected price(amount: number): string {
    return `R${amount.toFixed(2)}`;
  }
}
