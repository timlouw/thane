import { Service, computed, signal } from '@angular/core';
import { archiveOrder, fetchOrders, type OrderPage } from '../api.js';

/** orders per page */
const PAGE_SIZE = 5;

/** the latest answer kept for a page and search */
type Kept = { readonly token: number; readonly answer: OrderPage };

/** the state of the latest read of a page and search */
type Read =
  | { readonly token: number; readonly state: 'pending' }
  | { readonly token: number; readonly state: 'ok' }
  | { readonly token: number; readonly state: 'failed'; readonly message: string };

const keyOf = (page: number, search: string): string => JSON.stringify([page, search]);

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** The order list: what is read, kept, shown and archived. */
@Service()
export class OrderList {
  readonly page = signal(1);
  readonly search = signal('');
  readonly notice = signal('');

  private readonly kept = signal<ReadonlyMap<string, Kept>>(new Map());
  private readonly reads = signal<ReadonlyMap<string, Read>>(new Map());
  private readonly archived = signal<ReadonlySet<number>>(new Set());

  /** the token of the last read started; every read takes a higher one */
  private seq = 0;
  /** answers with a lower token belong to a read started before the last refresh and are ignored */
  private epoch = 0;

  private readonly key = computed(() => keyOf(this.page(), this.search()));
  private readonly latest = computed(() => this.reads().get(this.key()) ?? null);

  /** the kept answer for the page and search shown, or null */
  readonly shown = computed(() => this.kept().get(this.key())?.answer ?? null);

  readonly rows = computed(() => (this.shown()?.rows ?? []).filter((order) => !this.archived().has(order.id)));

  readonly failed = computed(() => this.latest()?.state === 'failed');

  readonly status = computed(() => {
    const latest = this.latest();
    if (this.shown() === null || latest === null) return '';
    if (latest.state === 'pending') return 'refreshing';
    if (latest.state === 'failed') return `could not refresh: ${latest.message}`;
    return '';
  });

  readonly message = computed(() => {
    const latest = this.latest();
    if (this.shown() === null) {
      return latest?.state === 'failed' ? `could not load orders: ${latest.message}` : 'loading orders';
    }
    return this.rows().length === 0 ? 'no orders' : '';
  });

  private readonly pages = computed(() => Math.max(1, Math.ceil((this.shown()?.total ?? 0) / PAGE_SIZE)));

  readonly canNext = computed(() => this.shown() !== null && this.page() < this.pages());

  readonly pager = computed(() => {
    const shown = this.shown();
    return shown === null ? `Page ${this.page()}` : `Page ${this.page()} of ${this.pages()}`;
  });

  readonly count = computed(() => {
    const shown = this.shown();
    if (shown === null) return '';
    return `${shown.total} ${shown.total === 1 ? 'order' : 'orders'}`;
  });

  constructor() {
    this.read();
  }

  /** the search text changed: page 1 of the new matches */
  setSearch(text: string): void {
    this.search.set(text);
    this.go(1);
  }

  prev(): void {
    this.go(this.page() - 1);
  }

  next(): void {
    this.go(this.page() + 1);
  }

  retry(): void {
    this.read();
  }

  refresh(): void {
    this.notice.set('');
    this.epoch = ++this.seq;
    this.kept.set(new Map());
    this.read();
  }

  archive(id: number): void {
    this.notice.set('');
    this.archived.update((ids) => new Set(ids).add(id));
    archiveOrder(id).then(
      () => this.read(),
      (err: unknown) => {
        this.archived.update((ids) => {
          const rest = new Set(ids);
          rest.delete(id);
          return rest;
        });
        this.notice.set(`could not archive #${id}: ${messageOf(err)}`);
      },
    );
  }

  private go(page: number): void {
    this.page.set(page);
    this.read();
  }

  /** reads the page and search shown */
  private read(): void {
    const page = this.page();
    const search = this.search();
    const key = keyOf(page, search);
    const token = ++this.seq;
    this.reads.update((reads) => new Map(reads).set(key, { token, state: 'pending' }));
    fetchOrders(page, search).then(
      (answer) => {
        if (token < this.epoch) return;
        this.kept.update((kept) => {
          const current = kept.get(key);
          return current !== undefined && current.token > token ? kept : new Map(kept).set(key, { token, answer });
        });
        this.reads.update((reads) =>
          reads.get(key)?.token === token ? new Map(reads).set(key, { token, state: 'ok' }) : reads,
        );
      },
      (err: unknown) => {
        if (token < this.epoch) return;
        this.reads.update((reads) =>
          reads.get(key)?.token === token
            ? new Map(reads).set(key, { token, state: 'failed', message: messageOf(err) })
            : reads,
        );
      },
    );
  }
}
