import { archiveOrder, fetchOrders } from './api.js';
import type { OrderPage } from './api.js';

export const PAGE_SIZE = 5;

export interface View {
  page: number;
  search: string;
}

/** One read of a page and search. `data` is the kept answer; it survives later reads and failures. */
export interface Entry {
  inFlight: boolean;
  data?: OrderPage;
  /** the latest read failed with this message; cleared when a read starts */
  error?: string;
}

export const pageCount = (total: number): number => Math.max(1, Math.ceil(total / PAGE_SIZE));

export const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * The orders the page shows: the kept answers, the view, the archived ids and the notice. A read whose entry was
 * replaced (by a newer read of the same page and search, or by refresh) is ignored when it lands.
 */
export class OrdersStore {
  #view: View = { page: 1, search: '' };
  #entries = new Map<string, Entry>();
  #archived = new Set<number>();
  #notice = '';
  #version = 0;
  #listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  getVersion = (): number => this.#version;

  get view(): View {
    return this.#view;
  }

  get notice(): string {
    return this.#notice;
  }

  /** the entry for the view shown, if any */
  shown(): Entry | undefined {
    return this.#entries.get(this.#keyOf(this.#view));
  }

  isArchived(id: number): boolean {
    return this.#archived.has(id);
  }

  /** asks for the view shown, unless its read is already in the air */
  show(): void {
    this.#read(this.#view, false);
    this.#changed();
  }

  goTo(page: number): void {
    this.#view = { page, search: this.#view.search };
    this.#read(this.#view, false);
    this.#changed();
  }

  setSearch(search: string): void {
    this.#view = { page: 1, search };
    this.#read(this.#view, false);
    this.#changed();
  }

  refresh(): void {
    this.#notice = '';
    this.#entries.clear();
    this.#read(this.#view, true);
    this.#changed();
  }

  archive(id: number): void {
    this.#notice = '';
    this.#archived.add(id);
    this.#changed();
    archiveOrder(id).then(
      () => {
        this.#read(this.#view, true);
        this.#changed();
      },
      (e: unknown) => {
        this.#archived.delete(id);
        this.#notice = `could not archive #${id}: ${messageOf(e)}`;
        this.#changed();
      },
    );
  }

  #keyOf(view: View): string {
    return JSON.stringify([view.search, view.page]);
  }

  #changed(): void {
    this.#version++;
    for (const listener of this.#listeners) listener();
  }

  #read(view: View, force: boolean): void {
    const key = this.#keyOf(view);
    const previous = this.#entries.get(key);
    if (previous?.inFlight && !force) return;
    const entry: Entry = { inFlight: true, data: previous?.data };
    this.#entries.set(key, entry);
    const current = () => this.#entries.get(key) === entry;
    fetchOrders(view.page, view.search).then(
      (answer) => {
        if (!current()) return;
        entry.inFlight = false;
        entry.data = answer;
        entry.error = undefined;
        this.#changed();
      },
      (e: unknown) => {
        if (!current()) return;
        entry.inFlight = false;
        entry.error = messageOf(e);
        this.#changed();
      },
    );
  }
}
