import { Component, computed, signal } from '@angular/core';
import { archiveOrder, fetchOrders } from '../api.js';
import type { Order, OrderPage } from '../api.js';

interface ReadState {
  id: number;
  pending: boolean;
  error: string | null;
}

const PAGE_SIZE = 5;

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

@Component({
  selector: 'app-root',
  template: `
    <input
      data-testid="search"
      type="text"
      aria-label="Search orders"
      [value]="search()"
      (input)="onSearch($event)"
    />
    <button data-testid="refresh" type="button" (click)="refresh()">Refresh</button>
    <div data-testid="status">{{ statusText() }}</div>
    <div data-testid="notice">{{ notice() }}</div>
    <div data-testid="orders">
      @if (!answer()) {
        @if (loadError(); as err) {
          could not load orders: {{ err }}
        } @else {
          loading orders
        }
      } @else if (rows().length === 0) {
        no orders
      } @else {
        <ul>
          @for (row of rows(); track row.id) {
            <li>
              <span data-testid="order">#{{ row.id }} {{ row.customer }} {{ money(row.amount) }}</span>
              <button data-testid="archive" type="button" (click)="archive(row.id)">Archive</button>
            </li>
          }
        </ul>
      }
    </div>
    @if (failed()) {
      <button data-testid="retry" type="button" (click)="retry()">Retry</button>
    }
    <button data-testid="prev" type="button" [disabled]="page() <= 1" (click)="go(page() - 1)">
      Prev
    </button>
    <span data-testid="pager">{{ pagerText() }}</span>
    <button data-testid="next" type="button" [disabled]="!hasNext()" (click)="go(page() + 1)">
      Next
    </button>
    <span data-testid="count">{{ countText() }}</span>
  `,
})
export class App {
  protected readonly page = signal(1);
  protected readonly search = signal('');
  private readonly cache = signal<Record<string, OrderPage>>({});
  private readonly reads = signal<Record<string, ReadState>>({});
  private readonly hidden = signal<ReadonlySet<number>>(new Set());
  protected readonly notice = signal('');

  private epoch = 0;
  private seq = 0;

  private readonly key = computed(() => this.keyOf(this.page(), this.search()));
  protected readonly answer = computed<OrderPage | undefined>(() => this.cache()[this.key()]);
  private readonly state = computed<ReadState | undefined>(() => this.reads()[this.key()]);
  protected readonly rows = computed<Order[]>(() => {
    const a = this.answer();
    const h = this.hidden();
    return a ? a.rows.filter((r) => !h.has(r.id)) : [];
  });
  protected readonly failed = computed(() => {
    const s = this.state();
    return !!s && !s.pending && s.error !== null;
  });
  protected readonly loadError = computed(() => {
    const s = this.state();
    return s && !s.pending ? s.error : null;
  });
  protected readonly statusText = computed(() => {
    const s = this.state();
    if (!this.answer() || !s) return '';
    if (s.pending) return 'refreshing';
    return s.error !== null ? `could not refresh: ${s.error}` : '';
  });
  private readonly pages = computed(() => {
    const a = this.answer();
    return Math.max(1, Math.ceil((a ? a.total : 0) / PAGE_SIZE));
  });
  protected readonly hasNext = computed(() => !!this.answer() && this.page() < this.pages());
  protected readonly pagerText = computed(() =>
    this.answer() ? `Page ${this.page()} of ${this.pages()}` : `Page ${this.page()}`,
  );
  protected readonly countText = computed(() => {
    const a = this.answer();
    if (!a) return '';
    return a.total === 1 ? '1 order' : `${a.total} orders`;
  });

  constructor() {
    this.read();
  }

  protected money(n: number): string {
    return 'R' + n.toFixed(2);
  }

  private keyOf(page: number, search: string): string {
    return JSON.stringify([search, page]);
  }

  private read(): void {
    const page = this.page();
    const search = this.search();
    const key = this.keyOf(page, search);
    const id = ++this.seq;
    const epoch = this.epoch;
    this.reads.update((r) => ({ ...r, [key]: { id, pending: true, error: null } }));
    fetchOrders(page, search).then(
      (res) => {
        if (epoch !== this.epoch) return;
        const cur = this.reads()[key];
        this.cache.update((c) => ({ ...c, [key]: res }));
        if (cur && cur.id === id) {
          this.reads.update((r) => ({ ...r, [key]: { id, pending: false, error: null } }));
        }
      },
      (e: unknown) => {
        if (epoch !== this.epoch) return;
        const cur = this.reads()[key];
        if (cur && cur.id === id) {
          this.reads.update((r) => ({
            ...r,
            [key]: { id, pending: false, error: messageOf(e) },
          }));
        }
      },
    );
  }

  protected onSearch(ev: Event): void {
    this.search.set((ev.target as HTMLInputElement).value);
    this.page.set(1);
    this.read();
  }

  protected go(p: number): void {
    this.page.set(Math.max(1, p));
    this.read();
  }

  protected retry(): void {
    this.read();
  }

  protected refresh(): void {
    this.epoch++;
    this.cache.set({});
    this.reads.set({});
    this.notice.set('');
    this.read();
  }

  protected archive(id: number): void {
    this.notice.set('');
    this.hidden.update((h) => new Set(h).add(id));
    archiveOrder(id).then(
      () => this.read(),
      (e: unknown) => {
        this.hidden.update((h) => {
          const n = new Set(h);
          n.delete(id);
          return n;
        });
        this.notice.set(`could not archive #${id}: ${messageOf(e)}`);
      },
    );
  }
}
