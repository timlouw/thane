import { Component, computed, signal } from '@angular/core';
import { archiveOrder, fetchOrders, type Order, type OrderPage } from '../api.js';

const PAGE_SIZE = 5;

/** What the app keeps for one page and search: the latest read's answer, and whether that read is in the air. */
interface Entry {
  /** the request that is the latest for this page and search; only its outcome may change the entry */
  reqId: number;
  pending: boolean;
  /** the latest answer that arrived for this page and search */
  answer: OrderPage | undefined;
  /** the message of the latest read, when it failed */
  error: string | undefined;
}

const pagesOf = (total: number): number => Math.max(1, Math.ceil(total / PAGE_SIZE));
const keyOf = (page: number, search: string): string => `${page}\u0000${search}`;
const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

@Component({
  selector: 'app-root',
  template: `
    <h1>Orders</h1>

    <label for="search-input">Search orders</label>
    <input
      id="search-input"
      data-testid="search"
      type="search"
      [value]="search()"
      (input)="onSearch($event)"
    />
    <button data-testid="refresh" type="button" (click)="refresh()">refresh</button>

    <div data-testid="orders">
      @if (answer() === undefined) {
        @if (error() !== undefined) {
          <p>could not load orders: {{ error() }}</p>
        } @else {
          <p>loading orders</p>
        }
      } @else if (rows().length === 0) {
        <p>no orders</p>
      } @else {
        <ul>
          @for (order of rows(); track order.id) {
            <li>
              <span data-testid="order">{{ rowText(order) }}</span>
              <button data-testid="archive" type="button" (click)="archive(order.id)">archive</button>
            </li>
          }
        </ul>
      }
    </div>

    <p data-testid="status" role="status">{{ status() }}</p>
    @if (error() !== undefined) {
      <button data-testid="retry" type="button" (click)="retry()">retry</button>
    }

    <nav>
      <button data-testid="prev" type="button" [disabled]="page() === 1" (click)="prev()">prev</button>
      <span data-testid="pager">{{ pagerText() }}</span>
      <button data-testid="next" type="button" [disabled]="!hasNext()" (click)="next()">next</button>
    </nav>
    <p data-testid="count">{{ countText() }}</p>

    <p data-testid="notice" role="alert">{{ notice() }}</p>
  `,
})
export class App {
  protected readonly search = signal('');
  protected readonly page = signal(1);
  /** every page and search the app has read, with the latest read of each */
  private readonly entries = signal<ReadonlyMap<string, Entry>>(new Map());
  /** the orders whose archive is in the air or was accepted: they never show */
  private readonly hidden = signal<ReadonlySet<number>>(new Set());
  protected readonly notice = signal('');
  private seq = 0;

  private readonly current = computed(() => this.entries().get(keyOf(this.page(), this.search())));
  protected readonly answer = computed(() => this.current()?.answer);
  protected readonly error = computed(() => this.current()?.error);
  protected readonly rows = computed(() => {
    const answer = this.answer();
    if (answer === undefined) return [];
    const hidden = this.hidden();
    return answer.rows.filter((order) => !hidden.has(order.id));
  });
  protected readonly hasNext = computed(() => {
    const answer = this.answer();
    return answer !== undefined && this.page() < pagesOf(answer.total);
  });
  protected readonly pagerText = computed(() => {
    const answer = this.answer();
    return answer === undefined
      ? `Page ${this.page()}`
      : `Page ${this.page()} of ${pagesOf(answer.total)}`;
  });
  protected readonly countText = computed(() => {
    const answer = this.answer();
    if (answer === undefined) return '';
    return answer.total === 1 ? '1 order' : `${answer.total} orders`;
  });
  protected readonly status = computed(() => {
    const entry = this.current();
    if (entry === undefined || entry.answer === undefined) return '';
    if (entry.pending) return 'refreshing';
    if (entry.error !== undefined) return `could not refresh: ${entry.error}`;
    return '';
  });

  constructor() {
    this.read(1, '');
  }

  protected rowText(order: Order): string {
    return `#${order.id} ${order.customer} R${order.amount.toFixed(2)}`;
  }

  protected onSearch(event: Event): void {
    const search = (event.target as HTMLInputElement).value;
    this.search.set(search);
    this.page.set(1);
    this.read(1, search);
  }

  protected prev(): void {
    if (this.page() <= 1) return;
    this.page.update((page) => page - 1);
    this.read(this.page(), this.search());
  }

  protected next(): void {
    if (!this.hasNext()) return;
    this.page.update((page) => page + 1);
    this.read(this.page(), this.search());
  }

  protected retry(): void {
    this.read(this.page(), this.search());
  }

  protected refresh(): void {
    this.notice.set('');
    this.entries.set(new Map());
    this.read(this.page(), this.search());
  }

  protected archive(id: number): void {
    this.notice.set('');
    this.hidden.update((hidden) => new Set(hidden).add(id));
    archiveOrder(id).then(
      () => this.read(this.page(), this.search()),
      (err: unknown) => {
        this.hidden.update((hidden) => {
          const next = new Set(hidden);
          next.delete(id);
          return next;
        });
        this.notice.set(`could not archive #${id}: ${messageOf(err)}`);
      },
    );
  }

  /** asks the server for a page and search; the answer is kept if it is still the latest read of that page */
  private read(page: number, search: string): void {
    const key = keyOf(page, search);
    const reqId = ++this.seq;
    const previous = this.entries().get(key);
    this.setEntry(key, { reqId, pending: true, answer: previous?.answer, error: undefined });
    fetchOrders(page, search).then(
      (result) => this.finish(key, reqId, { answer: result, error: undefined }),
      (err: unknown) => this.finish(key, reqId, { error: messageOf(err) }),
    );
  }

  private finish(key: string, reqId: number, outcome: { answer?: OrderPage; error?: string }): void {
    const previous = this.entries().get(key);
    if (previous === undefined || previous.reqId !== reqId) return;
    this.setEntry(key, {
      reqId,
      pending: false,
      answer: outcome.answer ?? previous.answer,
      error: outcome.error,
    });
  }

  private setEntry(key: string, entry: Entry): void {
    this.entries.update((entries) => new Map(entries).set(key, entry));
  }
}
