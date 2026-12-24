import { Component, ElementRef, computed, signal, viewChild } from '@angular/core';
import { archiveOrder, fetchOrders } from '../api.js';
import type { Order, OrderPage } from '../api.js';

const PAGE_SIZE = 5;

const keyOf = (page: number, search: string): string => JSON.stringify([page, search]);
const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

@Component({
  selector: 'app-root',
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  private readonly list = viewChild.required<ElementRef<HTMLElement>>('list');

  protected readonly search = signal('');
  private readonly page = signal(1);
  /** the latest answer of each page and search */
  private readonly kept = signal<ReadonlyMap<string, OrderPage>>(new Map());
  /** whether the latest read of the page shown is in the air */
  private readonly reading = signal(false);
  /** why the latest read of the page shown failed, or null when it did not */
  protected readonly readError = signal<string | null>(null);
  /** orders whose archive is in the air or was accepted */
  private readonly archived = signal<ReadonlySet<number>>(new Set());
  protected readonly notice = signal('');

  /** the number of the latest read of each page and search, forgotten by a refresh */
  private readonly latestRead = new Map<string, number>();
  private reads = 0;

  protected readonly answer = computed(() => this.kept().get(keyOf(this.page(), this.search())));
  protected readonly rows = computed<Order[]>(() => {
    const archived = this.archived();
    return this.answer()?.rows.filter((order) => !archived.has(order.id)) ?? [];
  });
  private readonly pages = computed(() => {
    const answer = this.answer();
    return answer ? Math.max(1, Math.ceil(answer.total / PAGE_SIZE)) : null;
  });
  protected readonly pager = computed(() => {
    const pages = this.pages();
    return pages === null ? `Page ${this.page()}` : `Page ${this.page()} of ${pages}`;
  });
  protected readonly count = computed(() => {
    const total = this.answer()?.total;
    if (total === undefined) return '';
    return total === 1 ? '1 order' : `${total} orders`;
  });
  protected readonly status = computed(() => {
    if (!this.answer()) return '';
    if (this.reading()) return 'refreshing';
    const error = this.readError();
    return error === null ? '' : `could not refresh: ${error}`;
  });
  protected readonly isFirst = computed(() => this.page() === 1);
  protected readonly isLast = computed(() => this.page() >= (this.pages() ?? 0));

  constructor() {
    void this.read();
  }

  protected label(order: Order): string {
    return `#${order.id} ${order.customer} R${order.amount.toFixed(2)}`;
  }

  protected onSearch(event: Event): void {
    const text = (event.target as HTMLInputElement).value;
    if (text === this.search()) return;
    this.search.set(text);
    this.page.set(1);
    void this.read();
  }

  protected turn(by: -1 | 1): void {
    this.page.update((page) => page + by);
    // a button about to be disabled would drop the keyboard focus
    if (by === -1 ? this.isFirst() : this.isLast()) this.list().nativeElement.focus();
    void this.read();
  }

  protected retry(): void {
    this.list().nativeElement.focus();
    void this.read();
  }

  protected refresh(): void {
    this.kept.set(new Map());
    this.latestRead.clear();
    this.notice.set('');
    void this.read();
  }

  protected async archive(id: number): Promise<void> {
    this.notice.set('');
    this.list().nativeElement.focus();
    this.archived.update((ids) => new Set(ids).add(id));
    try {
      await archiveOrder(id);
    } catch (error) {
      this.archived.update((ids) => new Set([...ids].filter((other) => other !== id)));
      this.notice.set(`could not archive #${id}: ${messageOf(error)}`);
      return;
    }
    await this.read();
  }

  /** reads the page shown; only the latest read of a page and search counts */
  private async read(): Promise<void> {
    const page = this.page();
    const search = this.search();
    const key = keyOf(page, search);
    const number = ++this.reads;
    this.latestRead.set(key, number);
    this.reading.set(true);
    this.readError.set(null);

    const isLatest = () => this.latestRead.get(key) === number;
    const isShown = () => key === keyOf(this.page(), this.search());
    try {
      const answer = await fetchOrders(page, search);
      if (!isLatest()) return;
      this.kept.update((kept) => new Map(kept).set(key, answer));
      if (isShown()) this.reading.set(false);
    } catch (error) {
      if (!isLatest() || !isShown()) return;
      this.readError.set(messageOf(error));
      this.reading.set(false);
    }
  }
}
