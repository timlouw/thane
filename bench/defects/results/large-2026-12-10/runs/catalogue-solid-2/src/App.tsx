import { createMemo, createSignal, For, Match, Show, Switch } from "solid-js";
import { fetchProduct, fetchProducts } from "./api.js";
import type { Category, Product, ProductDetail } from "./api.js";

type ListState =
  | { kind: "loading"; category: Category }
  | { kind: "error"; message: string }
  | { kind: "ok"; products: Product[] };

type DetailState =
  | { kind: "none" }
  | { kind: "loading"; id: number }
  | { kind: "error"; message: string }
  | { kind: "ok"; product: ProductDetail };

const CATEGORIES: Category[] = ["all", "mugs", "shirts"];

const price = (n: number) => `R${n.toFixed(2)}`;
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function App() {
  const [category, setCategory] = createSignal<Category>("all");
  const [list, setList] = createSignal<ListState>({ kind: "loading", category: "all" });
  const [selected, setSelected] = createSignal<number | null>(null);
  const [detail, setDetail] = createSignal<DetailState>({ kind: "none" });

  // Plain mirrors of the current question, so answers can be checked against it at once
  // (signal reads lag writes until the next flush).
  let currentCategory: Category = "all";
  let currentSelected: number | null = null;
  let listToken = 0;
  let detailToken = 0;

  const clearSelection = () => {
    detailToken++;
    currentSelected = null;
    setSelected(null);
    setDetail({ kind: "none" });
  };

  const askList = (cat: Category) => {
    const token = ++listToken;
    fetchProducts(cat).then(
      (products) => {
        if (token !== listToken) return;
        setList({ kind: "ok", products });
        if (currentSelected !== null && !products.some((p) => p.id === currentSelected)) {
          clearSelection();
        }
      },
      (e: unknown) => {
        if (token !== listToken) return;
        setList({ kind: "error", message: messageOf(e) });
      },
    );
  };

  const loadList = (cat: Category) => {
    setList({ kind: "loading", category: cat });
    askList(cat);
  };

  const chooseCategory = (cat: Category) => {
    if (cat === currentCategory) return;
    currentCategory = cat;
    setCategory(cat);
    loadList(cat);
  };

  const loadDetail = (id: number) => {
    const token = ++detailToken;
    setDetail({ kind: "loading", id });
    fetchProduct(id).then(
      (product) => {
        if (token !== detailToken) return;
        setDetail(
          product === null
            ? { kind: "error", message: `product #${id} not found` }
            : { kind: "ok", product },
        );
      },
      (e: unknown) => {
        if (token !== detailToken) return;
        setDetail({ kind: "error", message: messageOf(e) });
      },
    );
  };

  const select = (id: number) => {
    if (id === currentSelected) return;
    currentSelected = id;
    setSelected(id);
    loadDetail(id);
  };

  const retryDetail = () => {
    if (currentSelected !== null) loadDetail(currentSelected);
  };

  // The first question, asked as the page loads; its answer is written later, outside this body.
  askList("all");

  const rows = createMemo(() => {
    const l = list();
    return l.kind === "ok" ? l.products : [];
  });
  const loadingCategory = createMemo(() => {
    const l = list();
    return l.kind === "loading" ? l.category : undefined;
  });
  const listError = createMemo(() => {
    const l = list();
    return l.kind === "error" ? { message: l.message } : undefined;
  });
  const listLoaded = createMemo(() => list().kind === "ok");

  const detailLoading = createMemo(() => {
    const d = detail();
    return d.kind === "loading" ? { id: d.id } : undefined;
  });
  const detailError = createMemo(() => {
    const d = detail();
    return d.kind === "error" ? { message: d.message } : undefined;
  });
  const detailProduct = createMemo(() => {
    const d = detail();
    return d.kind === "ok" ? d.product : undefined;
  });

  const countText = () => {
    const n = rows().length;
    return `${n} ${n === 1 ? "product" : "products"}`;
  };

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

      <p data-testid="count">{countText()}</p>

      <section data-testid="list">
        <Switch>
          <Match when={loadingCategory()}>{(cat) => <p>loading {cat()}</p>}</Match>
          <Match when={listError()}>{(err) => <p>list error: {err().message}</p>}</Match>
          <Match when={listLoaded()}>
            <Show when={rows().length > 0} fallback={<p>no products</p>}>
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
                        {p.title} {price(p.price)}
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </Match>
        </Switch>
      </section>
      <Show when={listError()}>
        <button type="button" data-testid="retry-list" onClick={() => loadList(currentCategory)}>
          retry list
        </button>
      </Show>

      <section data-testid="detail">
        <Show when={selected() !== null} fallback={<p>select a product</p>}>
          <Switch>
            <Match when={detailLoading()}>{(d) => <p>loading #{d().id}</p>}</Match>
            <Match when={detailError()}>{(err) => <p>detail error: {err().message}</p>}</Match>
            <Match when={detailProduct()}>
              {(p) => (
                <article>
                  <h2>{p().title}</h2>
                  <p>{price(p().price)}</p>
                  <p>{p().description}</p>
                </article>
              )}
            </Match>
          </Switch>
        </Show>
      </section>
      <Show when={selected() !== null}>
        <button type="button" data-testid="retry-detail" onClick={retryDetail}>
          retry detail
        </button>
      </Show>
    </main>
  );
}
