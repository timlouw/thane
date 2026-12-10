import { createMemo, createSignal, For, Match, onSettled, Show, Switch } from "solid-js";
import { fetchProduct, fetchProducts } from "./api.js";
import type { Category, Product, ProductDetail } from "./api.js";

type ListState =
  | { status: "loading" }
  | { status: "ready"; items: Product[] }
  | { status: "error"; message: string };

type DetailState =
  | { status: "none" }
  | { status: "loading"; id: number }
  | { status: "ready"; product: ProductDetail }
  | { status: "error"; message: string };

const CATEGORIES: Category[] = ["all", "mugs", "shirts"];

const price = (n: number) => `R${n.toFixed(2)}`;
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function App() {
  const [category, setCategory] = createSignal<Category>("all");
  const [list, setList] = createSignal<ListState>({ status: "loading" });
  const [selected, setSelected] = createSignal<number | null>(null);
  const [detail, setDetail] = createSignal<DetailState>({ status: "none" });

  // Plain bookkeeping: which request is the current one, and what is selected now.
  let listRequest = 0;
  let detailRequest = 0;
  let currentCategory: Category = "all";
  let currentSelection: number | null = null;

  const clearSelection = () => {
    detailRequest++;
    currentSelection = null;
    setSelected(null);
    setDetail({ status: "none" });
  };

  const loadList = (cat: Category) => {
    const request = ++listRequest;
    setList({ status: "loading" });
    fetchProducts(cat).then(
      (items) => {
        if (request !== listRequest) return;
        setList({ status: "ready", items });
        if (currentSelection !== null && !items.some((p) => p.id === currentSelection)) {
          clearSelection();
        }
      },
      (e: unknown) => {
        if (request !== listRequest) return;
        setList({ status: "error", message: messageOf(e) });
      },
    );
  };

  const loadDetail = (id: number) => {
    const request = ++detailRequest;
    setDetail({ status: "loading", id });
    fetchProduct(id).then(
      (product) => {
        if (request !== detailRequest) return;
        setDetail(
          product
            ? { status: "ready", product }
            : { status: "error", message: `product #${id} not found` },
        );
      },
      (e: unknown) => {
        if (request !== detailRequest) return;
        setDetail({ status: "error", message: messageOf(e) });
      },
    );
  };

  const chooseCategory = (cat: Category) => {
    if (cat === currentCategory) return;
    currentCategory = cat;
    setCategory(cat);
    loadList(cat);
  };

  const select = (id: number) => {
    if (id === currentSelection) return;
    currentSelection = id;
    setSelected(id);
    loadDetail(id);
  };

  const retryDetail = () => {
    if (currentSelection !== null) loadDetail(currentSelection);
  };

  onSettled(() => {
    loadList(currentCategory);
  });

  const rows = createMemo(() => {
    const l = list();
    return l.status === "ready" ? l.items : [];
  });
  const listError = createMemo(() => {
    const l = list();
    return l.status === "error" ? l.message : null;
  });
  const shownProduct = createMemo(() => {
    const d = detail();
    return d.status === "ready" ? d.product : null;
  });
  const detailError = createMemo(() => {
    const d = detail();
    return d.status === "error" ? d.message : null;
  });
  const detailLoading = createMemo(() => {
    const d = detail();
    return d.status === "loading" ? d.id : null;
  });

  return (
    <main>
      <nav>
        <For each={CATEGORIES}>
          {(cat) => (
            <button
              type="button"
              data-testid={`category-${cat}`}
              aria-pressed={category() === cat ? "true" : "false"}
              onClick={() => chooseCategory(cat)}
            >
              {cat}
            </button>
          )}
        </For>
      </nav>

      <section>
        <div data-testid="list">
          <Switch>
            <Match when={list().status === "loading"}>
              <p>{`loading ${category()}`}</p>
            </Match>
            <Match when={listError() !== null}>
              <p>{`list error: ${listError() ?? ""}`}</p>
            </Match>
            <Match when={rows().length === 0}>
              <p>no products</p>
            </Match>
            <Match when={rows().length > 0}>
              <ul>
                <For each={rows()}>
                  {(p) => (
                    <li>
                      <button
                        type="button"
                        data-testid="product"
                        aria-current={selected() === p.id ? "true" : undefined}
                        onClick={() => select(p.id)}
                      >
                        {`${p.title} ${price(p.price)}`}
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            </Match>
          </Switch>
        </div>
        <Show when={listError() !== null}>
          <button type="button" data-testid="retry-list" onClick={() => loadList(currentCategory)}>
            retry
          </button>
        </Show>
        <p data-testid="count">{`${rows().length} ${rows().length === 1 ? "product" : "products"}`}</p>
      </section>

      <section>
        <div data-testid="detail">
          <Switch>
            <Match when={selected() === null}>
              <p>select a product</p>
            </Match>
            <Match when={detailLoading() !== null}>
              <p>{`loading #${detailLoading()}`}</p>
            </Match>
            <Match when={detailError() !== null}>
              <p>{`detail error: ${detailError() ?? ""}`}</p>
            </Match>
            <Match when={shownProduct()}>
              {(product) => (
                <article>
                  <h2>{product().title}</h2>
                  <p>{price(product().price)}</p>
                  <p>{product().description}</p>
                </article>
              )}
            </Match>
          </Switch>
        </div>
        <Show when={selected() !== null}>
          <button type="button" data-testid="retry-detail" onClick={retryDetail}>
            retry
          </button>
        </Show>
      </section>
    </main>
  );
}
