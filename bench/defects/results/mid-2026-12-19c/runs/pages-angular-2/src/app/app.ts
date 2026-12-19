import { Component, computed, signal } from '@angular/core';
import { archiveOrder, fetchOrders } from '../api.js';
import type { OrderPage } from '../api.js';

interface ReadState {
  loading: boolean;
  error: string | null;
}

const PAGE_SIZE = 5;
const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const keyOf = (page: number, search: string): string => `${page}|${search}`;

@Component({
  selector: 'app-root',
  template: `
    <h1>Orders</h1>
    <label>
      Search
      <input data-testid="search" type="text" [value]="search()" (input)="onSearch($event)" />
    </label>
    <button type="button" data-testid="refresh" (click)="refresh()">Refresh</button>

    <div data-testid="orders">
      @if (answer(); as a) {
        @if (rows().length === 0) {
          <p>no orders</p>
        } @else {
          <ul>
            @for (o of rows(); track o.id) {
              <li>
                <span data-testid="order">#{{ o.id }} {{ o.customer }} R{{ o.amount.toFixed(2) }}</span>
                <button type="button" data-testid="archive" (click)="archive(o.id)">Archive</button>
              </li>
            }
          </ul>
        }
      } @else if (state().error !== null) {
        <p>could not load orders: {{ state().error }}</p>
      } @else {
        <p>loading orders</p>
      }
    </div>

    <p data-testid="status">{{ statusText() }}</p>
    <p data-testid="notice">{{ notice() }}</p>

    @if (state().error !== null) {
      <button type="button" data-testid="retry" (click)="retry()">Retry</button>
    }

    <nav>
      <button type="button" data-testid="prev" [disabled]="page() <= 1" (click)="go(page() - 1)">
        Prev
      </button>
      <span data-testid="pager">{{ pagerText() }}</span>
      <button type="button" data-testid="next" [disabled]="!hasNext()" (click)="go(page() + 1)">
        Next
      </button>
    </nav>
    <p data-testid="count">{{ countText() }}</p>
  `,
})
export class App {
  protected readonly search = signal('');
  protected readonly page = signal(1);
  private readonly cache = signal<ReadonlyMap<string, OrderPage>>(new Map());
  private readonly reads = signal<ReadonlyMap<string, ReadState>>(new Map());
  private readonly archived = signal<ReadonlySet<number>>(new Set());
  protected readonly notice = signal('');

  private readonly latest = new Map<string, number>();
  private seq = 0;
  private epoch = 0;

  private readonly key = computed(() => keyOf(this.page(), this.search()));
  protected readonly answer = computed(() => this.cache().get(this.key()) ?? null);
  protected readonly state = computed<ReadState>(
    () => this.reads().get(this.key()) ?? { loading: false, error: null },
  );
  protected readonly rows = computed(() => {
    const gone = this.archived();
    return (this.answer()?.rows ?? []).filter((o) => !gone.has(o.id));
  });
  protected readonly pages = computed(() => {
    const a = this.answer();
    return a ? Math.max(1, Math.ceil(a.total / PAGE_SIZE)) : 1;
  });
  protected readonly hasNext = computed(() => this.answer() !== null && this.page() < this.pages());
  protected readonly pagerText = computed(() =>
    this.answer() ? `Page ${this.page()} of ${this.pages()}` : `Page ${this.page()}`,
  );
  protected readonly countText = computed(() => {
    const a = this.answer();
    return a ? `${a.total} ${a.total === 1 ? 'order' : 'orders'}` : '';
  });
  protected readonly statusText = computed(() => {
    const s = this.state();
    if (this.answer() === null) return '';
    if (s.loading) return 'refreshing';
    return s.error !== null ? `could not refresh: ${s.error}` : '';
  });

  constructor() {
    this.read(1, '');
  }

  protected onSearch(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.search.set(value);
    this.page.set(1);
    this.read(1, value);
  }

  protected go(page: number): void {
    this.page.set(page);
    this.read(page, this.search());
  }

  protected retry(): void {
    this.read(this.page(), this.search());
  }

  protected refresh(): void {
    this.epoch++;
    this.cache.set(new Map());
    this.reads.set(new Map());
    this.notice.set('');
    this.read(this.page(), this.search());
  }

  protected archive(id: number): void {
    this.notice.set('');
    this.archived.update((s) => new Set(s).add(id));
    archiveOrder(id).then(
      () => this.read(this.page(), this.search()),
      (e: unknown) => {
        this.archived.update((s) => {
          const n = new Set(s);
          n.delete(id);
          return n;
        });
        this.notice.set(`could not archive #${id}: ${message(e)}`);
      },
    );
  }

  private setRead(key: string, s: ReadState): void {
    this.reads.update((m) => new Map(m).set(key, s));
  }

  private read(page: number, search: string): void {
    const key = keyOf(page, search);
    const token = ++this.seq;
    const epoch = this.epoch;
    this.latest.set(key, token);
    this.setRead(key, { loading: true, error: null });
    fetchOrders(page, search).then(
      (answer) => {
        if (epoch !== this.epoch || this.latest.get(key) !== token) return;
        this.cache.update((m) => new Map(m).set(key, answer));
        this.setRead(key, { loading: false, error: null });
      },
      (e: unknown) => {
        if (epoch !== this.epoch || this.latest.get(key) !== token) return;
        this.setRead(key, { loading: false, error: message(e) });
      },
    );
  }
}
