import { Component, computed, signal } from '@angular/core';
import { fetchProduct, fetchProducts } from '../api.js';
import type { Category, Product, ProductDetail } from '../api.js';

type ListState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ok'; products: Product[] };

type DetailState =
  | { kind: 'none' }
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ok'; product: ProductDetail };

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

@Component({
  selector: 'app-root',
  template: `
    <div class="filter">
      @for (c of categories; track c) {
        <button type="button" [attr.data-testid]="'category-' + c" (click)="setCategory(c)">
          {{ c }}
        </button>
      }
    </div>

    <div data-testid="list">
      @switch (list().kind) {
        @case ('loading') {
          <p>loading {{ category() }}</p>
        }
        @case ('error') {
          <p>list error: {{ listError() }}</p>
          <button type="button" data-testid="retry-list" (click)="loadList()">retry</button>
        }
        @default {
          @if (rows().length === 0) {
            <p>no products</p>
          }
          <ul>
            @for (p of rows(); track p.id) {
              <li
                data-testid="product"
                [attr.aria-current]="p.id === selectedId() ? 'true' : null"
                (click)="select(p.id)"
              >
                {{ p.title }} {{ formatPrice(p.price) }}
              </li>
            }
          </ul>
        }
      }
    </div>

    <p data-testid="count">{{ countText() }}</p>

    <div data-testid="detail">
      @switch (detail().kind) {
        @case ('none') {
          <p>select a product</p>
        }
        @case ('loading') {
          <p>loading #{{ selectedId() }}</p>
        }
        @case ('error') {
          <p>detail error: {{ detailError() }}</p>
        }
        @case ('ok') {
          @if (detailProduct(); as p) {
            <h2>{{ p.title }}</h2>
            <p>{{ formatPrice(p.price) }}</p>
            <p>{{ p.description }}</p>
          }
        }
      }
      @if (selectedId() !== null) {
        <button type="button" data-testid="retry-detail" (click)="loadDetail()">retry</button>
      }
    </div>
  `,
})
export class App {
  readonly categories: Category[] = ['all', 'mugs', 'shirts'];
  readonly category = signal<Category>('all');
  readonly list = signal<ListState>({ kind: 'loading' });
  readonly selectedId = signal<number | null>(null);
  readonly detail = signal<DetailState>({ kind: 'none' });

  private listSeq = 0;
  private detailSeq = 0;

  readonly rows = computed(() => {
    const l = this.list();
    return l.kind === 'ok' ? l.products : [];
  });
  readonly countText = computed(() => {
    const n = this.rows().length;
    return n === 1 ? '1 product' : `${n} products`;
  });
  readonly listError = computed(() => {
    const l = this.list();
    return l.kind === 'error' ? l.message : '';
  });
  readonly detailError = computed(() => {
    const d = this.detail();
    return d.kind === 'error' ? d.message : '';
  });
  readonly detailProduct = computed(() => {
    const d = this.detail();
    return d.kind === 'ok' ? d.product : null;
  });

  constructor() {
    this.loadList();
  }

  formatPrice(n: number): string {
    return 'R' + n.toFixed(2);
  }

  setCategory(c: Category): void {
    if (c === this.category()) return;
    this.category.set(c);
    this.loadList();
  }

  loadList(): void {
    const seq = ++this.listSeq;
    const cat = this.category();
    this.list.set({ kind: 'loading' });
    fetchProducts(cat).then(
      (products) => {
        if (seq !== this.listSeq) return;
        this.list.set({ kind: 'ok', products });
        const id = this.selectedId();
        if (id !== null && !products.some((p) => p.id === id)) {
          this.clearSelection();
        }
      },
      (e: unknown) => {
        if (seq !== this.listSeq) return;
        this.list.set({ kind: 'error', message: messageOf(e) });
      },
    );
  }

  select(id: number): void {
    if (id === this.selectedId()) return;
    this.selectedId.set(id);
    this.loadDetail();
  }

  private clearSelection(): void {
    this.detailSeq++;
    this.selectedId.set(null);
    this.detail.set({ kind: 'none' });
  }

  loadDetail(): void {
    const id = this.selectedId();
    if (id === null) return;
    const seq = ++this.detailSeq;
    this.detail.set({ kind: 'loading' });
    fetchProduct(id).then(
      (product) => {
        if (seq !== this.detailSeq) return;
        this.detail.set(
          product === null
            ? { kind: 'error', message: `product #${id} not found` }
            : { kind: 'ok', product },
        );
      },
      (e: unknown) => {
        if (seq !== this.detailSeq) return;
        this.detail.set({ kind: 'error', message: messageOf(e) });
      },
    );
  }
}
