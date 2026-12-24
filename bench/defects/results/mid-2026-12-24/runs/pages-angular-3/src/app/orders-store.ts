import { Service, computed, signal } from '@angular/core';
import { OrderPage, archiveOrder, fetchOrders } from '../api.js';

const PAGE_SIZE = 5;

/** The latest answer kept for a page and search, and the number of the read that got it. */
interface Kept {
  seq: number;
  answer: OrderPage;
}

/** The latest read asked for, which is always a read of the page shown. */
interface Read {
  seq: number;
  pending: boolean;
  error: string | null;
}

const keyOf = (page: number, search: string): string => JSON.stringify([page, search]);
const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

@Service()
export class OrdersStore {
  private readonly pageNumber = signal(1);
  private readonly searchText = signal('');
  private readonly kept = signal<ReadonlyMap<string, Kept>>(new Map());
  private readonly latest = signal<Read>({ seq: 0, pending: false, error: null });
  /** Orders whose archive is in the air or was accepted. */
  private readonly archived = signal<ReadonlySet<number>>(new Set());
  private readonly noticeText = signal('');
  private lastSeq = 0;
  /** Reads numbered up to this one were dropped by a refresh. */
  private droppedSeq = 0;

  readonly page = this.pageNumber.asReadonly();
  readonly search = this.searchText.asReadonly();
  readonly notice = this.noticeText.asReadonly();

  private readonly answer = computed(
    () => this.kept().get(keyOf(this.page(), this.search()))?.answer ?? null,
  );

  /** The rows to show, or null while there is no answer to show. */
  readonly rows = computed(() => {
    const archived = this.archived();
    return this.answer()?.rows.filter((order) => !archived.has(order.id)) ?? null;
  });
  private readonly pages = computed(() => {
    const answer = this.answer();
    return answer ? Math.max(1, Math.ceil(answer.total / PAGE_SIZE)) : null;
  });
  readonly pager = computed(() => {
    const pages = this.pages();
    return pages === null ? `Page ${this.page()}` : `Page ${this.page()} of ${pages}`;
  });
  readonly count = computed(() => {
    const total = this.answer()?.total;
    if (total === undefined) return '';
    return total === 1 ? '1 order' : `${total} orders`;
  });
  readonly hasNext = computed(() => this.page() < (this.pages() ?? 0));
  readonly error = computed(() => this.latest().error);
  readonly status = computed(() => {
    if (!this.answer()) return '';
    const { pending, error } = this.latest();
    if (pending) return 'refreshing';
    return error === null ? '' : `could not refresh: ${error}`;
  });

  constructor() {
    this.reload();
  }

  setSearch(text: string): void {
    this.searchText.set(text);
    this.show(1);
  }

  previous(): void {
    this.show(this.page() - 1);
  }

  next(): void {
    this.show(this.page() + 1);
  }

  refresh(): void {
    this.droppedSeq = this.lastSeq;
    this.kept.set(new Map());
    this.noticeText.set('');
    this.reload();
  }

  async reload(): Promise<void> {
    const page = this.page();
    const search = this.search();
    const seq = ++this.lastSeq;
    this.latest.set({ seq, pending: true, error: null });
    try {
      const answer = await fetchOrders(page, search);
      this.keep(keyOf(page, search), { seq, answer });
      this.settle(seq, null);
    } catch (error) {
      this.settle(seq, messageOf(error));
    }
  }

  async archive(id: number): Promise<void> {
    this.noticeText.set('');
    this.archived.update((ids) => new Set(ids).add(id));
    try {
      await archiveOrder(id);
    } catch (error) {
      this.archived.update((ids) => new Set([...ids].filter((other) => other !== id)));
      this.noticeText.set(`could not archive #${id}: ${messageOf(error)}`);
      return;
    }
    await this.reload();
  }

  private show(page: number): void {
    this.pageNumber.set(page);
    this.reload();
  }

  private keep(key: string, next: Kept): void {
    if (next.seq <= this.droppedSeq || next.seq < (this.kept().get(key)?.seq ?? 0)) return;
    this.kept.update((kept) => new Map(kept).set(key, next));
  }

  private settle(seq: number, error: string | null): void {
    if (this.latest().seq === seq) this.latest.set({ seq, pending: false, error });
  }
}
