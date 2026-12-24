import { Component, ElementRef, inject, viewChild } from '@angular/core';
import { OrdersStore } from './orders-store';

@Component({
  selector: 'app-root',
  template: `
    <main>
      <h1>Orders</h1>

      <label for="search">Search</label>
      <input
        #searchInput
        id="search"
        type="search"
        autocomplete="off"
        data-testid="search"
        [value]="store.search()"
        (input)="store.setSearch(searchInput.value)"
      />

      <button type="button" data-testid="refresh" (click)="store.refresh()">refresh</button>

      <p role="status" data-testid="status">{{ store.status() }}</p>
      <p role="alert" data-testid="notice">{{ store.notice() }}</p>
      @if (store.error() !== null) {
        <button type="button" data-testid="retry" (click)="retry()">retry</button>
      }

      <div #list tabindex="-1" data-testid="orders">
        @let rows = store.rows();
        @if (rows) {
          @if (rows.length) {
            <ul>
              @for (order of rows; track order.id) {
                <li>
                  <span data-testid="order"
                    >#{{ order.id }} {{ order.customer }} R{{ order.amount.toFixed(2) }}</span
                  >
                  <button
                    type="button"
                    data-testid="archive"
                    [attr.aria-label]="'archive order #' + order.id"
                    (click)="archive(order.id)"
                  >
                    archive
                  </button>
                </li>
              }
            </ul>
          } @else {
            <p>no orders</p>
          }
        } @else if (store.error() !== null) {
          <p role="alert">could not load orders: {{ store.error() }}</p>
        } @else {
          <p role="status">loading orders</p>
        }
      </div>

      <nav aria-label="Pages">
        <button type="button" data-testid="prev" [disabled]="store.page() === 1" (click)="store.previous()">
          prev
        </button>
        <span data-testid="pager">{{ store.pager() }}</span>
        <button type="button" data-testid="next" [disabled]="!store.hasNext()" (click)="store.next()">
          next
        </button>
      </nav>

      <p data-testid="count">{{ store.count() }}</p>
    </main>
  `,
})
export class App {
  protected readonly store = inject(OrdersStore);
  private readonly list = viewChild.required<ElementRef<HTMLElement>>('list');

  protected retry(): void {
    this.keepFocus();
    this.store.reload();
  }

  protected archive(id: number): void {
    this.keepFocus();
    this.store.archive(id);
  }

  /** The button pressed is about to leave the page: focus moves to the list, not to nowhere. */
  private keepFocus(): void {
    this.list().nativeElement.focus();
  }
}
