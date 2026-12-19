import { Component, computed, signal } from '@angular/core';
import { fetchProduct, fetchProducts } from '../api.js';
import type { Category, Product, ProductDetail } from '../api.js';

type ListState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ok'; rows: Product[] };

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
    <div>
      @for (c of categories; track c) {
        <button type="button" [attr.data-testid]="'category-' + c" (click)="setCategory(c)">
          {{ c }}
        </button>
      }
    </div>

    <div data-testid="list">
      @let l = list();
      @switch (l.kind) {
        @case ('loading') {
          <p>loading {{ category() }}</p>
        }
        @case ('error') {
          <p>list error: {{ l.message }}</p>
          <button type="button" data-testid="retry-list" (click)="loadList()">retry</button>
        }
        @case ('ok') {
          @if (l.rows.length === 0) {
            <p>no products</p>
          }
          @for (p of l.rows; track p.id) {
            <div
              role="button"
              tabindex="0"
              data-testid="product"
              [attr.aria-current]="p.id === selectedId() ? 'true' : null"
              (click)="select(p.id)"
              (keydown.enter)="select(p.id)"
            >
              {{ p.title }} {{ price(p.price) }}
            </div>
          }
        }
      }
    </div>

    <p data-testid="count">{{ count() }}</p>

    <div data-testid="detail">
      @let d = detail();
      @switch (d.kind) {
        @case ('none') {
          <p>select a product</p>
        }
        @case ('loading') {
          <p>loading #{{ selectedId() }}</p>
        }
        @case ('error') {
          <p>detail error: {{ d.message }}</p>
        }
        @case ('ok') {
          <h2>{{ d.product.title }}</h2>
          <p>{{ price(d.product.price) }}</p>
          <p>{{ d.product.description }}</p>
        }
      }
      @if (selectedId() !== null) {
        <button type="button" data-testid="retry-detail" (click)="loadDetail()">retry</button>
      }
    </div>
  `,
})
export class App {
  protected readonly categories: Category[] = ['all', 'mugs', 'shirts'];
  protected readonly category = signal<Category>('all');
  protected readonly list = signal<ListState>({ kind: 'loading' });
  protected readonly selectedId = signal<number | null>(null);
  protected readonly detail = signal<DetailState>({ kind: 'none' });

  protected readonly count = computed(() => {
    const l = this.list();
    const n = l.kind === 'ok' ? l.rows.length : 0;
    return `${n} ${n === 1 ? 'product' : 'products'}`;
  });

  private listToken = 0;
  private detailToken = 0;

  constructor() {
    this.loadList();
  }

  protected price(n: number): string {
    return `R${n.toFixed(2)}`;
  }

  protected setCategory(c: Category): void {
    if (c === this.category()) return;
    this.category.set(c);
    this.loadList();
  }

  protected loadList(): void {
    const token = ++this.listToken;
    const category = this.category();
    this.list.set({ kind: 'loading' });
    fetchProducts(category).then(
      (rows) => {
        if (token !== this.listToken) return;
        this.list.set({ kind: 'ok', rows });
        const id = this.selectedId();
        if (id !== null && !rows.some((r) => r.id === id)) {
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
    if (id === this.selectedId()) return;
    this.selectedId.set(id);
    this.loadDetail();
  }

  protected loadDetail(): void {
    const id = this.selectedId();
    if (id === null) return;
    const token = ++this.detailToken;
    this.detail.set({ kind: 'loading' });
    fetchProduct(id).then(
      (product) => {
        if (token !== this.detailToken) return;
        this.detail.set(
          product
            ? { kind: 'ok', product }
            : { kind: 'error', message: `product #${id} not found` },
        );
      },
      (e: unknown) => {
        if (token !== this.detailToken) return;
        this.detail.set({ kind: 'error', message: messageOf(e) });
      },
    );
  }
}
