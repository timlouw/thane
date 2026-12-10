import { fetchProduct, fetchProducts } from './api.js';
import type { Category, Product, ProductDetail } from './api.js';

export type ListState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ok'; products: Product[] };

export type DetailState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ok'; product: ProductDetail };

export interface State {
  category: Category;
  list: ListState;
  selectedId: number | null;
  detail: DetailState;
}

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** The catalogue's state, outside React: each request carries a ticket and only the latest ticket's answer is kept. */
export class CatalogueStore {
  private state: State = {
    category: 'all',
    list: { status: 'loading' },
    selectedId: null,
    detail: { status: 'loading' },
  };
  private listeners = new Set<() => void>();
  private listTicket = 0;
  private detailTicket = 0;
  private started = false;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): State => this.state;

  private set(patch: Partial<State>): void {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }

  /** Loads the first list; calling it again does nothing. */
  start = (): void => {
    if (this.started) return;
    this.started = true;
    this.loadList();
  };

  setCategory = (category: Category): void => {
    if (category === this.state.category) return;
    this.set({ category });
    this.loadList();
  };

  retryList = (): void => {
    this.loadList();
  };

  select = (id: number): void => {
    if (id === this.state.selectedId) return;
    this.set({ selectedId: id });
    this.loadDetail();
  };

  retryDetail = (): void => {
    if (this.state.selectedId === null) return;
    this.loadDetail();
  };

  private loadList(): void {
    const ticket = ++this.listTicket;
    const category = this.state.category;
    this.set({ list: { status: 'loading' } });
    fetchProducts(category).then(
      (products) => {
        if (ticket !== this.listTicket) return;
        const patch: Partial<State> = { list: { status: 'ok', products } };
        const selected = this.state.selectedId;
        if (selected !== null && !products.some((p) => p.id === selected)) {
          this.detailTicket++;
          patch.selectedId = null;
          patch.detail = { status: 'loading' };
        }
        this.set(patch);
      },
      (err: unknown) => {
        if (ticket !== this.listTicket) return;
        this.set({ list: { status: 'error', message: messageOf(err) } });
      },
    );
  }

  private loadDetail(): void {
    const ticket = ++this.detailTicket;
    const id = this.state.selectedId;
    if (id === null) return;
    this.set({ detail: { status: 'loading' } });
    fetchProduct(id).then(
      (product) => {
        if (ticket !== this.detailTicket) return;
        this.set({
          detail:
            product === null
              ? { status: 'error', message: `product #${id} not found` }
              : { status: 'ok', product },
        });
      },
      (err: unknown) => {
        if (ticket !== this.detailTicket) return;
        this.set({ detail: { status: 'error', message: messageOf(err) } });
      },
    );
  }
}
