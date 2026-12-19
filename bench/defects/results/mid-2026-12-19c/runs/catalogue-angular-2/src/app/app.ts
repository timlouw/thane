import { Component, computed, signal } from '@angular/core';
import { fetchProduct, fetchProducts } from '../api.js';
import type { Category, Product, ProductDetail } from '../api.js';

type ListState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; rows: Product[] };

type DetailState =
  | { kind: 'none' }
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; product: ProductDetail };

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

@Component({
  selector: 'app-root',
  template: `
    <div class="filter">
      @for (c of categories; track c) {
        <button type="button" [attr.data-testid]="'category-' + c" [attr.aria-pressed]="category() === c" (click)="setCategory(c)">{{ c }}</button>
      }
    </div>
    <section>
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
            @for (p of rows(); track p.id) {
              <button type="button" data-testid="product" [attr.aria-current]="p.id === selectedId() ? 'true' : null" (click)="select(p.id)">{{ p.title }} {{ price(p.price) }}</button>
            } @empty {
              <p>no products</p>
            }
          }
        }
      </div>
      <p data-testid="count">{{ count() }}</p>
    </section>
    <section data-testid="detail">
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
        @case ('ready') {
          <h2>{{ detailProduct()?.title }}</h2>
          <p>{{ price(detailProduct()?.price ?? 0) }}</p>
          <p>{{ detailProduct()?.description }}</p>
        }
      }
      @if (selectedId() !== null) {
        <button type="button" data-testid="retry-detail" (click)="loadDetail()">retry</button>
      }
    </section>
  `,
})
export class App {
  protected readonly categories: Category[] = ['all', 'mugs', 'shirts'];
  protected readonly category = signal<Category>('all');
  protected readonly selectedId = signal<number | null>(null);
  protected readonly list = signal<ListState>({ kind: 'loading' });
  protected readonly detail = signal<DetailState>({ kind: 'none' });

  protected readonly rows = computed(() => {
    const l = this.list();
    return l.kind === 'ready' ? l.rows : [];
  });
  protected readonly count = computed(() => {
    const n = this.rows().length;
    return n === 1 ? '1 product' : `${n} products`;
  });
  protected readonly listError = computed(() => {
    const l = this.list();
    return l.kind === 'error' ? l.message : '';
  });
  protected readonly detailError = computed(() => {
    const d = this.detail();
    return d.kind === 'error' ? d.message : '';
  });
  protected readonly detailProduct = computed(() => {
    const d = this.detail();
    return d.kind === 'ready' ? d.product : null;
  });

  private listToken = 0;
  private detailToken = 0;

  constructor() {
    this.loadList();
  }

  protected price(n: number): string {
    return 'R' + n.toFixed(2);
  }

  protected setCategory(c: Category): void {
    this.category.set(c);
    this.loadList();
  }

  protected loadList(): void {
    const token = ++this.listToken;
    const category = this.category();
    this.list.set({ kind: 'loading' });
    let p: Promise<Product[]>;
    try {
      p = fetchProducts(category);
    } catch (e) {
      p = Promise.reject(e);
    }
    p.then(
      (rows) => {
        if (token !== this.listToken) return;
        this.list.set({ kind: 'ready', rows });
        const sel = this.selectedId();
        if (sel !== null && !rows.some((r) => r.id === sel)) {
          this.selectedId.set(null);
          this.detailToken++;
          this.detail.set({ kind: 'none' });
        }
      },
      (e: unknown) => {
        if (token !== this.listToken) return;
        this.list.set({ kind: 'error', message: messageOf(e) });
      },
    );
  }

  protected select(id: number): void {
    if (this.selectedId() === id) return;
    this.selectedId.set(id);
    this.loadDetail();
  }

  protected loadDetail(): void {
    const id = this.selectedId();
    if (id === null) return;
    const token = ++this.detailToken;
    this.detail.set({ kind: 'loading' });
    let p: Promise<ProductDetail | null>;
    try {
      p = fetchProduct(id);
    } catch (e) {
      p = Promise.reject(e);
    }
    p.then(
      (product) => {
        if (token !== this.detailToken) return;
        this.detail.set(
          product === null
            ? { kind: 'error', message: `product #${id} not found` }
            : { kind: 'ready', product },
        );
      },
      (e: unknown) => {
        if (token !== this.detailToken) return;
        this.detail.set({ kind: 'error', message: messageOf(e) });
      },
    );
  }
}
