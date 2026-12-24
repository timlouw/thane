import { For, Show, createSignal, onSettled } from "solid-js";
import { fetchProduct, fetchProducts } from "./api.js";
import type { Category, Product, ProductDetail } from "./api.js";

type ListState =
  | { status: "loading" }
  | { status: "ready"; products: Product[] }
  | { status: "failed"; message: string };

/** `request` identifies the question whose answer may still be written. */
type Selection = { id: number; request: number } & (
  | { status: "loading" }
  | { status: "ready"; product: ProductDetail }
  | { status: "failed"; message: string }
);

const CATEGORIES: Category[] = ["all", "mugs", "shirts"];

const price = (value: number) => `R${value.toFixed(2)}`;
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export default function App() {
  const [category, setCategory] = createSignal<Category>("all");
  const [list, setList] = createSignal<ListState>({ status: "loading" });
  const [selection, setSelection] = createSignal<Selection | null>(null);
  let listRequest = 0;
  let detailRequest = 0;

  function loadList(wanted: Category) {
    const request = ++listRequest;
    setList({ status: "loading" });
    fetchProducts(wanted).then(
      (products) => {
        if (request !== listRequest) return;
        setList({ status: "ready", products });
        // The selection follows the list.
        setSelection((current) => (current && products.some((p) => p.id === current.id) ? current : null));
      },
      (error: unknown) => {
        if (request !== listRequest) return;
        setList({ status: "failed", message: messageOf(error) });
      },
    );
  }

  function loadDetail(id: number) {
    const request = ++detailRequest;
    setSelection({ id, request, status: "loading" });
    // An answer is dropped when the selection has moved on or been cleared.
    const answer = (next: Selection) =>
      setSelection((current) => (current?.request === request ? next : current));
    fetchProduct(id).then(
      (product) =>
        answer(
          product
            ? { id, request, status: "ready", product }
            : { id, request, status: "failed", message: `product #${id} not found` },
        ),
      (error: unknown) => answer({ id, request, status: "failed", message: messageOf(error) }),
    );
  }

  function choose(wanted: Category) {
    if (wanted === category()) return;
    setCategory(wanted);
    loadList(wanted);
  }

  function select(id: number) {
    if (selection()?.id !== id) loadDetail(id);
  }

  function retryDetail() {
    const current = selection();
    if (current) loadDetail(current.id);
  }

  onSettled(() => loadList("all"));

  const rows = () => {
    const state = list();
    return state.status === "ready" ? state.products : [];
  };
  const listMessage = () => {
    const state = list();
    if (state.status === "loading") return `loading ${category()}`;
    if (state.status === "failed") return `list error: ${state.message}`;
    return "no products";
  };
  const product = () => {
    const current = selection();
    return current?.status === "ready" ? current.product : undefined;
  };
  const detailMessage = () => {
    const current = selection();
    if (!current) return "select a product";
    if (current.status === "loading") return `loading #${current.id}`;
    if (current.status === "failed") return `detail error: ${current.message}`;
    return "";
  };

  return (
    <main>
      <nav>
        <For each={CATEGORIES}>
          {(name) => (
            <button
              type="button"
              data-testid={`category-${name}`}
              aria-pressed={category() === name ? "true" : "false"}
              onClick={() => choose(name)}
            >
              {name}
            </button>
          )}
        </For>
      </nav>

      <p data-testid="count">{rows().length === 1 ? "1 product" : `${rows().length} products`}</p>

      <div data-testid="list">
        <Show when={rows().length > 0} fallback={<p>{listMessage()}</p>}>
          <ul>
            <For each={rows()}>
              {(item) => (
                <li>
                  <button
                    type="button"
                    data-testid="product"
                    aria-current={selection()?.id === item.id ? "true" : undefined}
                    onClick={() => select(item.id)}
                  >
                    {`${item.title} ${price(item.price)}`}
                  </button>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </div>
      <Show when={list().status === "failed"}>
        <button type="button" data-testid="retry-list" onClick={() => loadList(category())}>
          Retry
        </button>
      </Show>

      <section data-testid="detail">
        <Show when={product()} fallback={<p>{detailMessage()}</p>}>
          {(shown) => (
            <>
              <h2>{shown().title}</h2>
              <p>{price(shown().price)}</p>
              <p>{shown().description}</p>
            </>
          )}
        </Show>
      </section>
      <Show when={selection()}>
        <button type="button" data-testid="retry-detail" onClick={retryDetail}>
          Retry
        </button>
      </Show>
    </main>
  );
}
