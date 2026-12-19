import { createSignal, createMemo, createEffect, For, Show } from "solid-js";
import { fetchProducts, fetchProduct } from "./api.js";
import type { Category, Product, ProductDetail } from "./api.js";

type ListResult = { key: string; rows: Product[]; error: string | null };
type DetailResult = { key: string; item: ProductDetail | null; error: string | null };

const price = (n: number) => "R" + n.toFixed(2);
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function App() {
  const [category, setCategory] = createSignal<Category>("all");
  const [listTick, setListTick] = createSignal(0);
  const [listResult, setListResult] = createSignal<ListResult | null>(null);
  const [selected, setSelected] = createSignal<number | null>(null);
  const [detailTick, setDetailTick] = createSignal(0);
  const [detailResult, setDetailResult] = createSignal<DetailResult | null>(null);

  const listKey = createMemo(() => category() + ":" + listTick());
  const detailKey = createMemo(() =>
    selected() === null ? null : selected() + ":" + detailTick()
  );

  createEffect(
    () => ({ key: listKey(), cat: category() }),
    ({ key, cat }) => {
      let live = true;
      fetchProducts(cat).then(
        rows => {
          if (!live) return;
          setListResult({ key, rows, error: null });
          const sel = selected();
          if (sel !== null && !rows.some(r => r.id === sel)) setSelected(null);
        },
        e => {
          if (live) setListResult({ key, rows: [], error: msg(e) });
        }
      );
      return () => {
        live = false;
      };
    }
  );

  createEffect(
    () => ({ key: detailKey(), id: selected() }),
    ({ key, id }) => {
      if (key === null || id === null) return;
      let live = true;
      fetchProduct(id).then(
        item => {
          if (live) setDetailResult({ key, item, error: null });
        },
        e => {
          if (live) setDetailResult({ key, item: null, error: msg(e) });
        }
      );
      return () => {
        live = false;
      };
    }
  );

  const currentList = () => {
    const r = listResult();
    return r && r.key === listKey() ? r : null;
  };
  const rows = () => {
    const r = currentList();
    return r && r.error === null ? r.rows : [];
  };
  const currentDetail = () => {
    const r = detailResult();
    return r && r.key === detailKey() ? r : null;
  };

  return (
    <div>
      <div>
        <button data-testid="category-all" onClick={() => setCategory("all")}>all</button>
        <button data-testid="category-mugs" onClick={() => setCategory("mugs")}>mugs</button>
        <button data-testid="category-shirts" onClick={() => setCategory("shirts")}>shirts</button>
      </div>
      <div data-testid="list">
        <Show
          when={currentList()}
          fallback={<p>{"loading " + category()}</p>}
        >
          {r => (
            <Show
              when={r().error === null}
              fallback={
                <div>
                  <p>{"list error: " + r().error}</p>
                  <button data-testid="retry-list" onClick={() => setListTick(t => t + 1)}>
                    retry
                  </button>
                </div>
              }
            >
              <Show when={r().rows.length > 0} fallback={<p>no products</p>}>
                <ul>
                  <For each={r().rows}>
                    {p => (
                      <li
                        data-testid="product"
                        aria-current={selected() === p.id ? "true" : undefined}
                        onClick={() => setSelected(p.id)}
                      >
                        {p.title + " " + price(p.price)}
                      </li>
                    )}
                  </For>
                </ul>
              </Show>
            </Show>
          )}
        </Show>
      </div>
      <p data-testid="count">
        {rows().length + (rows().length === 1 ? " product" : " products")}
      </p>
      <div data-testid="detail">
        <Show when={selected() !== null} fallback={<p>select a product</p>}>
          <button data-testid="retry-detail" onClick={() => setDetailTick(t => t + 1)}>
            retry
          </button>
          <Show
            when={currentDetail()}
            fallback={<p>{"loading #" + selected()}</p>}
          >
            {d => (
              <Show
                when={d().error === null}
                fallback={<p>{"detail error: " + d().error}</p>}
              >
                <Show
                  when={d().item}
                  fallback={<p>{"detail error: product #" + selected() + " not found"}</p>}
                >
                  {item => (
                    <div>
                      <h2>{item().title}</h2>
                      <p>{price(item().price)}</p>
                      <p>{item().description}</p>
                    </div>
                  )}
                </Show>
              </Show>
            )}
          </Show>
        </Show>
      </div>
    </div>
  );
}
