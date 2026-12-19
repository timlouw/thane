# State Management

Thane doesn't ship a dedicated state management library. Instead, signals themselves serve as the state layer. This page covers common patterns for organizing state in Thane applications. State that a server holds stays in the async computed that loads it, and an action changes it, with `optimistic()` for the value the save is expected to give: [Async Data](async.md). It is not copied into a signal.

## Local Component State

Define signals inside `defineComponent` for state that belongs to a single component:

```typescript
export const Counter = defineComponent(() => {
  const count = signal(0);
  return html`<button @click=${count(count() + 1)}>Count: ${count()}</button>`;
});
```

Each instance has its own `count` signal. Multiple `Counter` instances maintain independent state.

## Shared Module-Level Signals

Define signals in a standalone `.ts` file and import them wherever needed:

```typescript
// state/global-state.ts
import { signal, computed } from 'thane';

export const count = signal(0);
export const doubled = computed(() => count() * 2);
```

```typescript
// components/display.ts
import { defineComponent, html } from 'thane';
import { count, doubled } from '../state/global-state.js';

export const Display = defineComponent(() => html`<p>${count()} × 2 = ${doubled()}</p>`);
```

```typescript
// components/controls.ts
import { defineComponent, html } from 'thane';
import { count } from '../state/global-state.js';

export const Controls = defineComponent(() => html`<button @click=${count(count() + 1)}>Increment</button>`);
```

Both components react to the same `count` signal. When `Controls` increments it, `Display` updates automatically.

### Writes Kept in the Store

A store can hand out its signals read-only and keep the writes to its own functions: a `ReadonlySignal` can be read
and followed, but not written, so every change goes through the store.

```typescript
// state/cart.ts
import { signal, type ReadonlySignal } from 'thane';

const items = signal<string[]>([]);
export const cart: ReadonlySignal<string[]> = items;
export const addToCart = (id: string) => items([...items(), id]);
```

`cart()` in a template follows the cart; `cart([])` elsewhere fails the build
([THANE419](lint-rules.md#thane419)).

### Objects and Functions of a Store

A store can group its signals in an object, and export plain functions that read them. A template calls each of
them the same way, and every binding follows what it shows:

```typescript
// state/cart.ts
import { signal, computed } from 'thane';

const count = signal(0);

export const cart = { count, total: computed(() => count() * 5) };
export const cartLabel = () => `${count()} items`;
```

```typescript
import { cart, cartLabel } from '../state/cart.js';

export const CartSummary = defineComponent(() => {
  const withTax = () => cart.total() * 1.15; // a helper over the store's signal
  return html`<p>${cart.count()}: ${cartLabel()}, ${withTax()}</p>`;
});
```

The compiler knows what each name is by its type: `cart.count` and `cart.total` are signals, which their bindings
subscribe to, and `cartLabel` is a function, whose binding follows the signals it reads as it runs
([Signals, Functions and Their Types](templates.md#signals-functions-and-their-types)).

## Nested Signals for Lists

For lists where individual items need fine-grained updates, use `Signal<Signal<T>[]>` — an outer signal holding an array of inner signals:

```typescript
import { signal } from 'thane';
import type { Signal } from 'thane';

interface Product {
  id: number;
  title: string;
  price: number;
  cartCount: number;
}

// Outer signal: the list itself
export const products = signal<Signal<Product>[]>([]);
```

### Why Nested Signals?

With a flat `Signal<Product[]>`, changing one product means writing a new array: every list that shows it compares
each row with the new array (by key, which is cheap) and updates the changed row. With nested signals, writing one
product's signal updates the bindings that read it, and no list is touched:

```typescript
// Update one product: only its bindings update
const target = products().find((p) => p().id === productId);
if (target) {
  target({ ...target(), cartCount: target().cartCount + 1 });
}
```

The outer signal only fires when the array itself changes (items added/removed). The inner signals fire when individual items change.

### Loading the List from an API

A list that comes from a server is loaded by an async computed, which makes the signal of each item in its
function ([Async Data](async.md)):

```typescript
import { computed, signal } from 'thane';
import type { Signal } from 'thane';
import type { Product } from '../models/product.models.js';

// A signal for each product, made once for a load. `abort` is the run's AbortSignal
export const catalogue = computed(async (abort) => {
  const loaded: Product[] = await api.products(abort);
  return loaded.map((product) => signal({ ...product, cartCount: 0 }));
});

// The products there are: none until the catalogue has loaded
const NONE: Signal<Product>[] = [];
export const products = computed(() => catalogue() ?? NONE);
```

A page shows the catalogue by its state, `when(catalogue, ready, { loading, failed })`, and everything else reads
`products()`. The signals are made in the async computed's function, which runs once for a load, and not in a
plain `computed()`, which can run again whenever it is read
([A Computed Makes No Signals](signals.md#a-computed-makes-no-signals)). The example store is written this way
([E-Commerce App](examples/e-commerce-app.md#global-state)).

## Computed Derived State

Use `computed()` for values derived from other signals:

```typescript
import { signal, computed } from 'thane';

export const products = signal<Signal<Product>[]>([]);

export const cartCount = computed(() => products().reduce((sum, p) => sum + p().cartCount, 0));

export const cartTotal = computed(() =>
  products()
    .reduce((total, p) => total + p().cartCount * p().price, 0)
    .toFixed(2),
);
```

A computed that nothing subscribes to computes again only when it is read after a dependency changed. One that a
template shows computes again when a dependency changes, and updates the page when its value is different.

## State That Starts from Other State

A computed cannot be written. State that starts from other state and is then changed by the user, such as the fields
of a form that edits a loaded record, or the row that is selected in a list, is a `linked()` signal:

```typescript
import { defineComponent, linked, html, repeat } from 'thane';
import { user, addresses } from './store.js';

export const EditUser = defineComponent(() => {
  const name = linked(() => user()?.name ?? '');
  const chosen = linked(() => addresses()[0]?.id);
  return html`
    <input bind:value=${name} />
    <ul>
      ${repeat(
        addresses(),
        (address) =>
          html`<li class:chosen=${chosen() === address.id} @click=${chosen(address.id)}>${address.street}</li>`,
        { key: 'id' },
      )}
    </ul>
  `;
});
```

`name` is the loaded name until something is typed, and `chosen` the first address until a row is clicked. When
`user` changes (another user, or the same one loaded again after a save), `name` is the loaded name again; when
`addresses` changes, `chosen` is the first address again. Nothing is saved until the form is, by an
[action](async.md#saving-a-change) that reads `name()`, sends it, and shows it over `user` with `optimistic()`.

Do not copy one signal into another with an effect: a linked signal is that copy, declared where the value is
([Linked Signals](signals.md#linked-signals)).

## Who Disposes a Computed or an Effect

A `computed()`, a `linked()` signal or an `effect()` subscribes to the signals it reads. One created in a module, like
`cartCount` above, lives as long as the page. One created in a component's setup (or `onMount`) belongs to the
component, and is disposed when the component is destroyed, so a page that derives from a store leaves nothing
subscribed to the store when the router leaves it:

```typescript
export const CartPage = defineComponent(() => {
  const cartProducts = computed(() => products().filter((p) => p().cartCount > 0));
  effect(() => (document.title = `Cart (${cartProducts().length})`));
  return html`…`;
});
```

An effect owns what one of its runs creates in the same way: before it runs again, and when it is disposed, it runs
the `onCleanup()` functions of the run, and disposes the computeds, linked signals and effects the run created:

```typescript
effect(() => {
  const id = setInterval(tick, delay());
  onCleanup(() => clearInterval(id));
});
```

Anything created elsewhere (in an event handler, or after a `setTimeout`) belongs to nothing: dispose it yourself, with
`.dispose()` on a computed or a linked signal, and the function `effect()` returns.

## localStorage Persistence

Persist state across page reloads with an effect that reads what is saved:

```typescript
const STORAGE_KEY = 'appState';

// Load on startup
const loadState = (): Product[] => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed.products) ? parsed.products : [];
  } catch {
    return [];
  }
};

// Hydrate signals from localStorage
const hydrated = loadState();
export const products = signal<Signal<Product>[]>(hydrated.map((p) => signal(p)));

// Save whenever the list, or one of its products, changes
effect(() => {
  const all = products().map((p) => p());
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ products: all }));
  } catch {
    return;
  }
});
```

The effect reads the list and every product's signal, so it runs again when any of them is written.

## Cross-Route State

When using the router, module-level signals persist across route navigations because they live in a shared module — not inside a component's lifecycle:

```typescript
// state/store.ts — imported by multiple route pages
export const query = signal('');
```

Navigating between routes that import `query` sees the same signal instance. The state survives route transitions.
An async computed in a store is shared the same way, and keeps what it loaded from one page to the next
([In a Store](async.md#in-a-store)).

## Patterns Summary

| Pattern                                | When to use                                         |
| :------------------------------------- | :-------------------------------------------------- |
| Local signals inside `defineComponent` | State owned by a single component instance          |
| Module-level signals in a shared file  | State shared across multiple components or routes   |
| Nested signals (`Signal<Signal<T>[]>`) | Lists where individual items update independently   |
| `computed()`                           | Derived values (totals, filters, formatted strings) |
| `linked()`                             | State that starts from other state and is then written (a form's fields, a selection) |
| An `effect()` + `localStorage`         | Persist state across page reloads                   |
| A `ReadonlySignal` and its functions   | A store whose writes go through its own functions   |
| An async computed                      | State that is loaded from a server ([Async Data](async.md)) |
| An action with `optimistic()`          | A change that is saved to a server                  |

← [Back to Docs](README.md)
