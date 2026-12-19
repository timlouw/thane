import { Component, computed, signal } from '@angular/core';
import { archiveOrder, fetchOrders } from '../api.js';
import type { Order, OrderPage } from '../api.js';

type ReadState = { seq: number; pending: boolean; error: string };

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

@Component({
  selector: 'app-root',
  template: `
    <h1>Orders</h1>
    <label for="search">Search</label>
    <input id="search" data-testid="search" type="text" [value]="search()" (input)="onSearch($event)" />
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
                <button type="button" data-testid="archive" (click)="archive(o)">Archive</button>
              </li>
            }
          </ul>
        }
      } @else if (state().error) {
        <p>could not load orders: {{ state().error }}</p>
      } @else {
        <p>loading orders</p>
      }
    </div>
    <p data-testid="status">{{ status() }}</p>
    <p data-testid="notice">{{ notice() }}</p>
    @if (state().error) {
      <button type="button" data-testid="retry" (click)="load()">Retry</button>
    }
    <div>
      <button type="button" data-testid="prev" [disabled]="page() <= 1" (click)="go(-1)">Prev</button>
      <span data-testid="pager">{{ pager() }}</span>
      <button type="button" data-testid="next" [disabled]="!hasNext()" (click)="go(1)">Next</button>
    </div>
    <p data-testid="count">{{ count() }}</p>
  `,
})
export class App {
  protected readonly search = signal('');
  protected readonly page = signal(1);
  private readonly cache = signal<Record<string, OrderPage>>({});
  private readonly reads = signal<Record<string, ReadState>>({});
  private readonly hidden = signal<ReadonlySet<number>>(new Set());
  protected readonly notice = signal('');
  private seq = 0;
  private generation = 0;

  private readonly key = computed(() => `${this.page()}|${this.search()}`);
  protected readonly answer = computed(() => this.cache()[this.key()]);
  protected readonly state = computed<ReadState>(
    () => this.reads()[this.key()] ?? { seq: 0, pending: false, error: '' },
  );
  protected readonly rows = computed<Order[]>(() => {
    const hidden = this.hidden();
    return (this.answer()?.rows ?? []).filter((o) => !hidden.has(o.id));
  });
  private readonly pages = computed(() => Math.max(1, Math.ceil((this.answer()?.total ?? 0) / 5)));
  protected readonly hasNext = computed(() => !!this.answer() && this.page() < this.pages());
  protected readonly pager = computed(() =>
    this.answer() ? `Page ${this.page()} of ${this.pages()}` : `Page ${this.page()}`,
  );
  protected readonly count = computed(() => {
    const a = this.answer();
    return a ? `${a.total} ${a.total === 1 ? 'order' : 'orders'}` : '';
  });
  protected readonly status = computed(() => {
    if (!this.answer()) return '';
    const s = this.state();
    if (s.error) return `could not refresh: ${s.error}`;
    return s.pending ? 'refreshing' : '';
  });

  constructor() {
    this.load();
  }

  protected load(): void {
    const page = this.page();
    const search = this.search();
    const key = this.key();
    const seq = ++this.seq;
    const generation = this.generation;
    this.reads.update((r) => ({ ...r, [key]: { seq, pending: true, error: '' } }));
    fetchOrders(page, search).then(
      (answer) => {
        if (generation !== this.generation || this.reads()[key]?.seq !== seq) return;
        this.cache.update((c) => ({ ...c, [key]: answer }));
        this.reads.update((r) => ({ ...r, [key]: { seq, pending: false, error: '' } }));
      },
      (e: unknown) => {
        if (generation !== this.generation || this.reads()[key]?.seq !== seq) return;
        this.reads.update((r) => ({ ...r, [key]: { seq, pending: false, error: message(e) } }));
      },
    );
  }

  protected onSearch(event: Event): void {
    this.search.set((event.target as HTMLInputElement).value);
    this.page.set(1);
    this.load();
  }

  protected go(delta: number): void {
    this.page.update((p) => Math.max(1, p + delta));
    this.load();
  }

  protected refresh(): void {
    this.generation++;
    this.cache.set({});
    this.reads.set({});
    this.notice.set('');
    this.load();
  }

  protected archive(order: Order): void {
    this.notice.set('');
    this.hidden.update((h) => new Set(h).add(order.id));
    archiveOrder(order.id).then(
      () => this.load(),
      (e: unknown) => {
        this.hidden.update((h) => {
          const n = new Set(h);
          n.delete(order.id);
          return n;
        });
        this.notice.set(`could not archive #${order.id}: ${message(e)}`);
      },
    );
  }
}
