import { Component, computed, signal } from '@angular/core';
import { archiveOrder, fetchOrders } from '../api.js';
import type { Order, OrderPage } from '../api.js';

const PAGE_SIZE = 5;

/** The latest answer kept for one page and search; `seq` is the number of the read that gave it */
interface Answer {
  readonly rows: readonly Order[];
  readonly total: number;
  readonly seq: number;
}

/** What is known about one page and search */
interface KeyState {
  readonly answer: Answer | null;
  /** the number of the latest read of this page and search */
  readonly latest: number;
  /** the latest read is in the air */
  readonly pending: boolean;
  /** the latest read failed with this message */
  readonly failure: string | null;
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function money(amount: number): string {
  return `R${amount.toFixed(2)}`;
}

@Component({
  selector: 'app-root',
  template: `
    <h1>Orders</h1>

    <label for="search-box">Search</label>
    <input id="search-box" data-testid="search" type="search" (input)="onSearch($event)" />

    <p><button type="button" data-testid="refresh" (click)="refresh()">Refresh</button></p>

    <p data-testid="status" role="status">{{ status() }}</p>
    <p data-testid="notice" role="alert">{{ notice() }}</p>

    <section data-testid="orders" aria-label="Orders">
      @if (message(); as text) {
        <p>{{ text }}</p>
      } @else {
        <ul>
          @for (order of rows(); track order.id) {
            <li>
              <span data-testid="order">{{ rowText(order) }}</span>
              <button type="button" data-testid="archive" (click)="archive(order.id)">Archive</button>
            </li>
          }
        </ul>
      }
    </section>

    @if (failure() !== null) {
      <p><button type="button" data-testid="retry" (click)="reload()">Retry</button></p>
    }

    <nav aria-label="Pages">
      <button type="button" data-testid="prev" [disabled]="page() === 1" (click)="go(-1)">Previous</button>
      <span data-testid="pager">{{ pagerText() }}</span>
      <button type="button" data-testid="next" [disabled]="!nextEnabled()" (click)="go(1)">Next</button>
    </nav>
    <p data-testid="count">{{ countText() }}</p>
  `,
})
export class App {
  readonly search = signal('');
  readonly page = signal(1);
  readonly notice = signal('');

  /** kept answers and the state of the latest read, by page and search */
  private readonly store = signal<ReadonlyMap<string, KeyState>>(new Map());
  /** orders whose archive is in the air or was accepted: they never show again */
  private readonly archived = signal<ReadonlySet<number>>(new Set());

  /** the number of the last read started */
  private seq = 0;
  /** reads numbered up to this one were dropped by a refresh and are ignored */
  private floor = 0;

  private readonly key = computed(() => `${this.page()},${this.search()}`);
  private readonly entry = computed<KeyState | null>(() => this.store().get(this.key()) ?? null);
  private readonly answer = computed<Answer | null>(() => this.entry()?.answer ?? null);
  readonly failure = computed<string | null>(() => this.entry()?.failure ?? null);

  readonly rows = computed<readonly Order[]>(() => {
    const hidden = this.archived();
    return (this.answer()?.rows ?? []).filter((order) => !hidden.has(order.id));
  });

  readonly message = computed<string | null>(() => {
    const answer = this.answer();
    if (answer !== null) {
      return this.rows().length === 0 ? 'no orders' : null;
    }
    const failure = this.failure();
    return failure !== null ? `could not load orders: ${failure}` : 'loading orders';
  });

  readonly status = computed<string>(() => {
    if (this.answer() === null) {
      return '';
    }
    if (this.entry()?.pending) {
      return 'refreshing';
    }
    const failure = this.failure();
    return failure !== null ? `could not refresh: ${failure}` : '';
  });

  readonly pages = computed(() => Math.max(1, Math.ceil((this.answer()?.total ?? 0) / PAGE_SIZE)));

  readonly pagerText = computed(() =>
    this.answer() !== null ? `Page ${this.page()} of ${this.pages()}` : `Page ${this.page()}`,
  );

  readonly countText = computed(() => {
    const answer = this.answer();
    if (answer === null) {
      return '';
    }
    return answer.total === 1 ? '1 order' : `${answer.total} orders`;
  });

  readonly nextEnabled = computed(() => this.answer() !== null && this.page() < this.pages());

  constructor() {
    this.reload();
  }

  rowText(order: Order): string {
    return `#${order.id} ${order.customer} ${money(order.amount)}`;
  }

  onSearch(event: Event): void {
    this.search.set((event.target as HTMLInputElement).value);
    this.page.set(1);
    this.reload();
  }

  go(step: number): void {
    this.page.update((page) => page + step);
    this.reload();
  }

  refresh(): void {
    this.notice.set('');
    this.floor = this.seq;
    this.store.set(new Map());
    this.reload();
  }

  archive(id: number): void {
    this.notice.set('');
    this.archived.update((hidden) => new Set(hidden).add(id));
    archiveOrder(id).then(
      () => this.reload(),
      (err: unknown) => {
        this.archived.update((hidden) => {
          const next = new Set(hidden);
          next.delete(id);
          return next;
        });
        this.notice.set(`could not archive #${id}: ${messageOf(err)}`);
      },
    );
  }

  /** reads the page and search shown */
  reload(): void {
    const page = this.page();
    const search = this.search();
    const key = `${page},${search}`;
    const seq = ++this.seq;
    this.changeEntry(key, (entry) => ({
      answer: entry?.answer ?? null,
      latest: seq,
      pending: true,
      failure: null,
    }));
    fetchOrders(page, search).then(
      (result) => this.landed(key, seq, result),
      (err: unknown) => this.failed(key, seq, messageOf(err)),
    );
  }

  private landed(key: string, seq: number, result: OrderPage): void {
    if (seq <= this.floor) {
      return;
    }
    this.changeEntry(key, (entry) => {
      if (entry === undefined) {
        return undefined;
      }
      const newer = entry.answer === null || seq > entry.answer.seq;
      const answer = newer ? { rows: result.rows, total: result.total, seq } : entry.answer;
      return seq === entry.latest
        ? { ...entry, answer, pending: false, failure: null }
        : { ...entry, answer };
    });
  }

  private failed(key: string, seq: number, message: string): void {
    if (seq <= this.floor) {
      return;
    }
    this.changeEntry(key, (entry) =>
      entry !== undefined && seq === entry.latest
        ? { ...entry, pending: false, failure: message }
        : undefined,
    );
  }

  /** replaces the state of one key; a change that returns undefined leaves the store as it is */
  private changeEntry(key: string, change: (entry: KeyState | undefined) => KeyState | undefined): void {
    this.store.update((store) => {
      const entry = change(store.get(key));
      if (entry === undefined) {
        return store;
      }
      const next = new Map(store);
      next.set(key, entry);
      return next;
    });
  }
}
