import { createSignal, For, Match, onSettled, Show, Switch } from "solid-js";
import { fetchProduct, fetchProducts } from "./api.js";
import type { Category, Product, ProductDetail } from "./api.js";

type ListState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; products: Product[] };

type DetailState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "missing" }
  | { kind: "ready"; product: ProductDetail };

const CATEGORIES: Category[] = ["all", "mugs", "shirts"];

const price = (n: number) => `R${n.toFixed(2)}`;
const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

export default function App() {
  const [category, setCategory] = createSignal<Category>("all");
  const [list, setList] = createSignal<ListState>({ kind: "loading" });
  const [selectedId, setSelectedId] = createSignal<number | null>(null);
  const [detail, setDetail] = createSignal<DetailState>({ kind: "loading" });

  // Each request gets a number; only the answer to the latest request may show.
  let listRequest = 0;
  let detailRequest = 0;

  const loadDetail = (id: number) => {
    const request = ++detailRequest;
    setDetail({ kind: "loading" });
    fetchProduct(id).then(
      product => {
        if (request !== detailRequest) return;
        setDetail(product ? { kind: "ready", product } : { kind: "missing" });
      },
      err => {
        if (request !== detailRequest) return;
        setDetail({ kind: "error", message: messageOf(err) });
      }
    );
  };

  const deselect = () => {
    detailRequest++;
    setSelectedId(null);
  };

  const loadList = (cat: Category) => {
    const request = ++listRequest;
    setList({ kind: "loading" });
    fetchProducts(cat).then(
      products => {
        if (request !== listRequest) return;
        setList({ kind: "ready", products });
        const id = selectedId();
        if (id !== null && !products.some(p => p.id === id)) deselect();
      },
      err => {
        if (request !== listRequest) return;
        setList({ kind: "error", message: messageOf(err) });
      }
    );
  };

  const chooseCategory = (cat: Category) => {
    if (cat === category()) return;
    setCategory(cat);
    loadList(cat);
  };

  const select = (id: number) => {
    if (id === selectedId()) return;
    setSelectedId(id);
    loadDetail(id);
  };

  const retryDetail = () => {
    const id = selectedId();
    if (id !== null) loadDetail(id);
  };

  onSettled(() => {
    loadList(category());
  });

  const rows = () => {
    const state = list();
    return state.kind === "ready" ? state.products : [];
  };

  const listError = () => {
    const state = list();
    return state.kind === "error" ? state.message : null;
  };

  const detailError = () => {
    const state = detail();
    return state.kind === "error" ? state.message : null;
  };

  const detailProduct = () => {
    const state = detail();
    return state.kind === "ready" ? state.product : null;
  };

  const count = () => {
    const n = rows().length;
    return `${n} ${n === 1 ? "product" : "products"}`;
  };

  return (
    <main>
      <h1>Products</h1>

      <nav>
        <For each={CATEGORIES}>
          {cat => (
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

      <p data-testid="count">{count()}</p>

      <section data-testid="list">
        <Switch>
          <Match when={list().kind === "loading"}>
            <p>{`loading ${category()}`}</p>
          </Match>
          <Match when={listError() !== null}>
            <p>
              <span>{`list error: ${listError()}`}</span>{" "}
              <button type="button" data-testid="retry-list" onClick={() => loadList(category())}>
                retry
              </button>
            </p>
          </Match>
          <Match when={list().kind === "ready"}>
            <Show when={rows().length > 0} fallback={<p>no products</p>}>
              <ul>
                <For each={rows()}>
                  {product => (
                    <li>
                      <button
                        type="button"
                        data-testid="product"
                        aria-current={selectedId() === product.id ? "true" : undefined}
                        onClick={() => select(product.id)}
                      >
                        {`${product.title} ${price(product.price)}`}
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </Match>
        </Switch>
      </section>

      <section data-testid="detail">
        <Show when={selectedId() !== null} fallback={<p>select a product</p>}>
          <Switch>
            <Match when={detail().kind === "loading"}>
              <p>{`loading #${selectedId()}`}</p>
            </Match>
            <Match when={detail().kind === "missing"}>
              <p>{`detail error: product #${selectedId()} not found`}</p>
            </Match>
            <Match when={detailError() !== null}>
              <p>{`detail error: ${detailError()}`}</p>
            </Match>
            <Match when={detailProduct()}>
              {product => (
                <article>
                  <h2>{product().title}</h2>
                  <p>{price(product().price)}</p>
                  <p>{product().description}</p>
                </article>
              )}
            </Match>
          </Switch>
          <button type="button" data-testid="retry-detail" onClick={retryDetail}>
            retry
          </button>
        </Show>
      </section>
    </main>
  );
}
