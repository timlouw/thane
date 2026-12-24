import { computed, Service, signal } from '@angular/core';
import { archiveOrder, fetchOrders } from '../api.js';
import type { OrderPage } from '../api.js';

/** The latest read asked for a page and search */
interface Read {
  readonly seq: number;
  readonly state: 'pending' | 'done' | 'failed';
  readonly message: string;
}

/** The latest answer for a page and search, with the number of the read that got it */
interface Answer {
  readonly seq: number;
  readonly data: OrderPage;
}

const keyOf = (page: number, search: string): string => JSON.stringify([page, search]);
const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

@Service()
export class OrdersStore {
  private readonly pageState = signal(1);
  private readonly searchState = signal('');
  private readonly answers = signal<ReadonlyMap<string, Answer>>(new Map());
  private readonly reads = signal<ReadonlyMap<string, Read>>(new Map());
  /** Orders whose archive is in the air or was accepted */
  private readonly archived = signal<ReadonlySet<number>>(new Set());
  private readonly noticeState = signal('');
  private lastSeq = 0;
  /** Reads up to this number were asked before the last refresh: their answers are not kept */
  private droppedSeq = 0;

  readonly page = this.pageState.asReadonly();
  readonly search = this.searchState.asReadonly();
  readonly notice = this.noticeState.asReadonly();

  private readonly key = computed(() => keyOf(this.page(), this.search()));
  private readonly answer = computed(() => this.answers().get(this.key())?.data);
  private readonly latestRead = computed(() => this.reads().get(this.key()));

  /** The rows to list, or null while the page shown has no answer */
  readonly rows = computed(() => {
    const archived = this.archived();
    return this.answer()?.rows.filter((order) => !archived.has(order.id)) ?? null;
  });
  readonly total = computed(() => this.answer()?.total ?? null);
  readonly pages = computed(() => {
    const total = this.total();
    return total === null ? null : Math.max(1, Math.ceil(total / 5));
  });
  readonly failed = computed(() => this.latestRead()?.state === 'failed');
  readonly errorMessage = computed(() => this.latestRead()?.message ?? '');
  readonly status = computed(() => {
    const read = this.latestRead();
    if (!this.answer() || !read) return '';
    if (read.state === 'pending') return 'refreshing';
    return read.state === 'failed' ? `could not refresh: ${read.message}` : '';
  });

  constructor() {
    void this.load();
  }

  setSearch(search: string): void {
    if (search === this.search()) return;
    this.searchState.set(search);
    this.pageState.set(1);
    void this.load();
  }

  goTo(page: number): void {
    this.pageState.set(page);
    void this.load();
  }

  retry(): void {
    void this.load();
  }

  refresh(): void {
    this.droppedSeq = this.lastSeq;
    this.answers.set(new Map());
    this.noticeState.set('');
    void this.load();
  }

  async archive(id: number): Promise<void> {
    if (this.archived().has(id)) return;
    this.noticeState.set('');
    this.archived.update((ids) => new Set(ids).add(id));
    try {
      await archiveOrder(id);
    } catch (error) {
      this.archived.update((ids) => new Set([...ids].filter((other) => other !== id)));
      this.noticeState.set(`could not archive #${id}: ${messageOf(error)}`);
      return;
    }
    void this.load();
  }

  /** Reads the page shown */
  private async load(): Promise<void> {
    const page = this.page();
    const search = this.search();
    const key = keyOf(page, search);
    const seq = ++this.lastSeq;
    this.setRead(key, { seq, state: 'pending', message: '' });
    try {
      const data = await fetchOrders(page, search);
      this.keep(key, { seq, data });
      this.settle(key, { seq, state: 'done', message: '' });
    } catch (error) {
      this.settle(key, { seq, state: 'failed', message: messageOf(error) });
    }
  }

  private keep(key: string, answer: Answer): void {
    const kept = this.answers().get(key);
    if (answer.seq <= this.droppedSeq || (kept && kept.seq > answer.seq)) return;
    this.answers.update((answers) => new Map(answers).set(key, answer));
  }

  private settle(key: string, read: Read): void {
    if (this.reads().get(key)?.seq === read.seq) this.setRead(key, read);
  }

  private setRead(key: string, read: Read): void {
    this.reads.update((reads) => new Map(reads).set(key, read));
  }
}
