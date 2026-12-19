// The reference orders in Angular 22: signals, and the reads as plain promises. Every answer is kept under its page
// and search (`kept`), with the read of that key in the air and the failure of its latest read. What shows is the
// entry of the page and search shown, so an answer for another key is kept and never shown. The archives in the air
// or accepted (`archived`) are left out of every answer, whatever it is and whenever it arrived. A resource() keeps
// one answer, of the request it has now, so the cache of pages is kept here by hand.
import { Component, computed, signal } from '@angular/core';
import { type OrderPage, archiveOrder, fetchOrders } from '../api.js';

interface Entry {
  /** the latest answer that arrived for the key */
  answer?: OrderPage;
  /** the latest read of the key, while it is in the air */
  reading?: number;
  /** the message of the latest read, when it failed */
  failure?: string;
}

const PER_PAGE = 5;
const keyOf = (page: number, search: string): string => `${page}\n${search}`;

@Component({
  selector: 'app-root',
  template: `
    <input #box data-testid="search" placeholder="search" [value]="search()" (input)="show(1, box.value)" />
    <button data-testid="refresh" (click)="refresh()">refresh</button>
    <p data-testid="status">{{ status() }}</p>
    <p data-testid="notice">{{ notice() }}</p>
    <section data-testid="orders">
      @if (answer(); as answer) {
        @if (rows().length === 0) {
          <p>no orders</p>
        } @else {
          <ul>
            @for (order of rows(); track order.id) {
              <li>
                <span data-testid="order">#{{ order.id }} {{ order.customer }} {{ amount(order.amount) }}</span>
                <button data-testid="archive" (click)="archive(order.id)">archive</button>
              </li>
            }
          </ul>
        }
      } @else if (failed()) {
        <p>could not load orders: {{ entry().failure }}</p>
      } @else {
        <p>loading orders</p>
      }
    </section>
    @if (failed()) {
      <button data-testid="retry" (click)="read(page(), search())">retry</button>
    }
    <nav>
      <button data-testid="prev" [disabled]="page() <= 1" (click)="show(page() - 1, search())">prev</button>
      <span data-testid="pager">
        {{ answer() === undefined ? 'Page ' + page() : 'Page ' + page() + ' of ' + pages() }}
      </span>
      <button
        data-testid="next"
        [disabled]="answer() === undefined || page() >= pages()"
        (click)="show(page() + 1, search())"
      >
        next
      </button>
    </nav>
    <p data-testid="count">{{ count() }}</p>
  `,
})
export class App {
  protected readonly page = signal(1);
  protected readonly search = signal('');
  private readonly kept = signal<ReadonlyMap<string, Entry>>(new Map());
  private readonly archived = signal<ReadonlySet<number>>(new Set());
  protected readonly notice = signal('');
  private reads = 0;

  protected readonly entry = computed(() => this.kept().get(keyOf(this.page(), this.search())) ?? {});
  protected readonly answer = computed(() => this.entry().answer);
  /** the latest read of the page shown failed, and no read of it is in the air */
  protected readonly failed = computed(() => this.entry().failure !== undefined && this.entry().reading === undefined);
  protected readonly rows = computed(() =>
    (this.answer()?.rows ?? []).filter((order) => !this.archived().has(order.id)),
  );
  protected readonly pages = computed(() => Math.max(1, Math.ceil((this.answer()?.total ?? 0) / PER_PAGE)));
  protected readonly count = computed(() => {
    const total = this.answer()?.total;
    return total === undefined ? '' : total === 1 ? '1 order' : `${total} orders`;
  });
  protected readonly status = computed(() => {
    const entry = this.entry();
    if (entry.answer === undefined) return '';
    if (entry.reading !== undefined) return 'refreshing';
    return entry.failure !== undefined ? `could not refresh: ${entry.failure}` : '';
  });

  constructor() {
    this.read(1, '');
  }

  protected amount(value: number): string {
    return `R${value.toFixed(2)}`;
  }

  protected show(page: number, search: string): void {
    this.page.set(page);
    this.search.set(search);
    this.read(page, search);
  }

  protected refresh(): void {
    this.kept.set(new Map());
    this.notice.set('');
    this.read(this.page(), this.search());
  }

  protected read(page: number, search: string): void {
    const key = keyOf(page, search);
    const mine = ++this.reads;
    this.write(key, { answer: this.kept().get(key)?.answer, reading: mine });
    fetchOrders(page, search).then(
      (answer) => {
        const before = this.kept().get(key) ?? {};
        this.write(key, before.reading === mine ? { answer } : { ...before, answer });
      },
      (thrown: Error) => {
        const before = this.kept().get(key) ?? {};
        if (before.reading === mine) this.write(key, { answer: before.answer, failure: thrown.message });
      },
    );
  }

  protected archive(id: number): void {
    this.archived.update((archived) => new Set(archived).add(id));
    this.notice.set('');
    archiveOrder(id).then(
      // the page shown when the server accepts is read again
      () => this.read(this.page(), this.search()),
      (thrown: Error) => {
        this.archived.update((archived) => {
          const next = new Set(archived);
          next.delete(id);
          return next;
        });
        this.notice.set(`could not archive #${id}: ${thrown.message}`);
      },
    );
  }

  private write(key: string, entry: Entry): void {
    this.kept.update((kept) => new Map(kept).set(key, entry));
  }
}
