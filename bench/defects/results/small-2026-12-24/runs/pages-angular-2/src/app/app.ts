import { Component, inject } from '@angular/core';
import { OrderList } from './orders';

@Component({
  selector: 'app-root',
  template: `
    <main>
      <h1>Orders</h1>

      <label for="search">Search orders</label>
      <input #box id="search" data-testid="search" type="search" (input)="list.setSearch(box.value)" />

      <div data-testid="orders">
        @if (list.message(); as message) {
          <p>{{ message }}</p>
        }
        <ul>
          @for (order of list.rows(); track order.id) {
            <li>
              <span data-testid="order">#{{ order.id }} {{ order.customer }} {{ money(order.amount) }}</span>
              <button type="button" data-testid="archive" (click)="list.archive(order.id)">archive</button>
            </li>
          }
        </ul>
      </div>

      <nav aria-label="Pages">
        <button type="button" data-testid="prev" [disabled]="list.page() === 1" (click)="list.prev()">prev</button>
        <span data-testid="pager">{{ list.pager() }}</span>
        <button type="button" data-testid="next" [disabled]="!list.canNext()" (click)="list.next()">next</button>
      </nav>

      <p data-testid="count">{{ list.count() }}</p>
      <p data-testid="status" role="status">{{ list.status() }}</p>
      <p data-testid="notice" aria-live="polite">{{ list.notice() }}</p>

      @if (list.failed()) {
        <button type="button" data-testid="retry" (click)="list.retry()">retry</button>
      }
      <button type="button" data-testid="refresh" (click)="list.refresh()">refresh</button>
    </main>
  `,
})
export class App {
  protected readonly list = inject(OrderList);

  protected money(amount: number): string {
    return `R${amount.toFixed(2)}`;
  }
}
