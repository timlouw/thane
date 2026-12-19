import { createSignal, For, Show, onSettled } from 'solid-js';
import { fetchProducts, fetchProduct } from './api.js';
import type { Category, Product, ProductDetail } from './api.js';

type ListState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ok'; rows: Product[] };
type DetailState =
  | { kind: 'none' }
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ok'; product: ProductDetail };

const price = (n: number) => 'R' + n.toFixed(2);
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function App() {
  const [category, setCategory] = createSignal<Category>('all');
  const [list, setList] = createSignal<ListState>({ kind: 'loading' });
  const [selected, setSelected] = createSignal<number | null>(null);
  const [detail, setDetail] = createSignal<DetailState>({ kind: 'none' });

  let listToken = 0;
  let detailToken = 0;
  let current: Category = 'all';
  let currentId: number | null = null;

  const loadList = () => {
    const token = ++listToken;
    const cat = current;
    setList({ kind: 'loading' });
    fetchProducts(cat).then(
      rows => {
        if (token !== listToken) return;
        setList({ kind: 'ok', rows });
        if (currentId !== null && !rows.some(r => r.id === currentId)) select(null);
      },
      (e: unknown) => {
        if (token !== listToken) return;
        setList({ kind: 'error', message: messageOf(e) });
      },
    );
  };

  const loadDetail = () => {
    const token = ++detailToken;
    const id = currentId;
    if (id === null) {
      setDetail({ kind: 'none' });
      return;
    }
    setDetail({ kind: 'loading' });
    fetchProduct(id).then(
      p => {
        if (token !== detailToken) return;
        setDetail(
          p ? { kind: 'ok', product: p } : { kind: 'error', message: `product #${id} not found` },
        );
      },
      (e: unknown) => {
        if (token !== detailToken) return;
        setDetail({ kind: 'error', message: messageOf(e) });
      },
    );
  };

  const select = (id: number | null) => {
    currentId = id;
    setSelected(id);
    loadDetail();
  };

  const pick = (c: Category) => {
    current = c;
    setCategory(c);
    loadList();
  };

  onSettled(() => {
    loadList();
  });

  const rows = () => {
    const l = list();
    return l.kind === 'ok' ? l.rows : [];
  };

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
          if (l.kind === 'error') {
            return (
              <>
                <span>{`list error: ${l.message}`}</span>
                <button data-testid="retry-list" onClick={() => loadList()}>retry</button>
              </>
            );
          }
          if (l.rows.length === 0) return 'no products';
          return (
            <For each={l.rows}>
              {p => (
                <div
                  data-testid="product"
                  aria-current={selected() === p.id ? 'true' : undefined}
                  onClick={() => select(p.id)}
                >
                  {`${p.title} ${price(p.price)}`}
                </div>
              )}
            </For>
          );
        })()}
      </div>
      <div data-testid="count">
        {rows().length === 1 ? '1 product' : `${rows().length} products`}
      </div>
      <div data-testid="detail">
        {(() => {
          const d = detail();
          const id = selected();
          if (d.kind === 'none') return 'select a product';
          if (d.kind === 'loading') return `loading #${id}`;
          if (d.kind === 'error') return `detail error: ${d.message}`;
          return (
            <>
              <div>{d.product.title}</div>
              <div>{price(d.product.price)}</div>
              <div>{d.product.description}</div>
            </>
          );
        })()}
      </div>
      <Show when={selected() !== null}>
        <button data-testid="retry-detail" onClick={() => loadDetail()}>retry</button>
      </Show>
    </div>
  );
}
