import { createSignal, createEffect, createMemo, For, Show } from 'solid-js';
import { fetchProducts, fetchProduct } from './api.js';
import type { Category, Product, ProductDetail } from './api.d.ts';

type ListState =
  | { kind: 'loading' }
  | { kind: 'ok'; rows: Product[] }
  | { kind: 'error'; message: string };
type DetailState =
  | { kind: 'loading' }
  | { kind: 'ok'; product: ProductDetail }
  | { kind: 'error'; message: string };

const price = (n: number) => 'R' + n.toFixed(2);
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function App() {
  const [category, setCategory] = createSignal<Category>('all');
  const [listTick, setListTick] = createSignal(0);
  const [list, setList] = createSignal<ListState>({ kind: 'loading' });
  const [selected, setSelected] = createSignal<number | null>(null);
  const [detailTick, setDetailTick] = createSignal(0);
  const [detail, setDetail] = createSignal<DetailState>({ kind: 'loading' });
  let selectedNow: number | null = null;

  const select = (id: number | null) => {
    selectedNow = id;
    setSelected(id);
  };

  createEffect(
    () => [category(), listTick()] as const,
    ([cat]) => {
      let current = true;
      setList({ kind: 'loading' });
      fetchProducts(cat).then(
        rows => {
          if (!current) return;
          setList({ kind: 'ok', rows });
          if (selectedNow !== null && !rows.some(r => r.id === selectedNow)) select(null);
        },
        (e: unknown) => {
          if (current) setList({ kind: 'error', message: messageOf(e) });
        },
      );
      return () => {
        current = false;
      };
    },
  );

  createEffect(
    () => [selected(), detailTick()] as const,
    ([id]) => {
      if (id === null) return;
      let current = true;
      setDetail({ kind: 'loading' });
      fetchProduct(id).then(
        p => {
          if (!current) return;
          setDetail(
            p
              ? { kind: 'ok', product: p }
              : { kind: 'error', message: `product #${id} not found` },
          );
        },
        (e: unknown) => {
          if (current) setDetail({ kind: 'error', message: messageOf(e) });
        },
      );
      return () => {
        current = false;
      };
    },
  );

  const rows = createMemo(() => {
    const l = list();
    return l.kind === 'ok' ? l.rows : [];
  });

  const pick = (c: Category) => setCategory(c);

  return (
    <div>
      <div>
        <button data-testid="category-all" onClick={() => pick('all')}>all</button>
        <button data-testid="category-mugs" onClick={() => pick('mugs')}>mugs</button>
        <button data-testid="category-shirts" onClick={() => pick('shirts')}>shirts</button>
      </div>
      <div data-testid="list">
        {(() => {
          const l = list();
          if (l.kind === 'loading') return `loading ${category()}`;
          if (l.kind === 'error') return `list error: ${l.message}`;
          if (l.rows.length === 0) return 'no products';
          return null;
        })()}
        <For each={rows()}>
          {p => (
            <div
              data-testid="product"
              aria-current={selected() === p.id ? 'true' : undefined}
              onClick={() => select(p.id)}
            >
              {p.title} {price(p.price)}
            </div>
          )}
        </For>
        <Show when={list().kind === 'error'}>
          <button data-testid="retry-list" onClick={() => setListTick(t => t + 1)}>retry</button>
        </Show>
      </div>
      <div data-testid="count">
        {rows().length === 1 ? '1 product' : `${rows().length} products`}
      </div>
      <div data-testid="detail">
        {(() => {
          const id = selected();
          if (id === null) return 'select a product';
          const d = detail();
          if (d.kind === 'loading' || (d.kind === 'ok' && d.product.id !== id)) return `loading #${id}`;
          if (d.kind === 'error') return `detail error: ${d.message}`;
          return (
            <div>
              <div>{d.product.title}</div>
              <div>{price(d.product.price)}</div>
              <div>{d.product.description}</div>
            </div>
          );
        })()}
        <Show when={selected() !== null}>
          <button data-testid="retry-detail" onClick={() => setDetailTick(t => t + 1)}>retry</button>
        </Show>
      </div>
    </div>
  );
}
