import { Component, computed, inject } from '@angular/core';
import type { Order } from '../api.js';
import { OrdersStore } from './orders-store';

@Component({
  selector: 'app-root',
  template: `
    <main>
      <h1>Orders</h1>

      <label>
        Search
        <input
          type="search"
          data-testid="search"
          autocomplete="off"
          [value]="store.search()"
          (input)="onSearch($event)"
        />
      </label>
      <button type="button" data-testid="refresh" (click)="store.refresh()">refresh</button>

      <p role="status" data-testid="status">{{ store.status() }}</p>
      <p role="alert" data-testid="notice">{{ store.notice() }}</p>

      <div data-testid="orders">
        @if (store.rows(); as rows) {
          @if (rows.length) {
            <ul>
              @for (order of rows; track order.id) {
                <li>
                  <span data-testid="order">{{ describe(order) }}</span>
                  <button
                    type="button"
                    data-testid="archive"
                    [attr.aria-label]="'archive order ' + order.id"
                    (click)="store.archive(order.id)"
                  >
                    archive
                  </button>
                </li>
              }
            </ul>
          } @else {
            <p>no orders</p>
          }
        } @else if (store.failed()) {
          <p role="alert">could not load orders: {{ store.errorMessage() }}</p>
        } @else {
          <p>loading orders</p>
        }
      </div>

      @if (store.failed()) {
        <button type="button" data-testid="retry" (click)="store.retry()">retry</button>
      }

      <nav aria-label="Pages">
        <button
          type="button"
          data-testid="prev"
          [disabled]="store.page() === 1"
          (click)="store.goTo(store.page() - 1)"
        >
          prev
        </button>
        <span data-testid="pager">
          Page {{ store.page() }}
          @if (store.pages(); as pages) {
            of {{ pages }}
          }
        </span>
        <button
          type="button"
          data-testid="next"
          [disabled]="store.page() >= (store.pages() ?? 0)"
          (click)="store.goTo(store.page() + 1)"
        >
          next
        </button>
      </nav>

      <p data-testid="count">{{ count() }}</p>
    </main>
  `,
})
export class App {
  protected readonly store = inject(OrdersStore);

  protected readonly count = computed(() => {
    const total = this.store.total();
    if (total === null) return '';
    return total === 1 ? '1 order' : `${total} orders`;
  });

  protected describe(order: Order): string {
    return `#${order.id} ${order.customer} R${order.amount.toFixed(2)}`;
  }

  protected onSearch(event: Event): void {
    this.store.setSearch((event.target as HTMLInputElement).value);
  }
}
