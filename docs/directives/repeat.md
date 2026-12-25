# repeat — List Rendering

`repeat()` renders a list of items using a keyed reconciler. It tracks each row's item by its key and performs minimal DOM operations — adding, removing, reordering, and updating nodes directly without a virtual DOM diff.

## Syntax

```typescript
${repeat(items(), (item) => html`<li>${item.name}</li>`, { key: 'id', empty: html`<li>None</li>` })}
```

The three arguments are the items, the row and the options, `repeat(items, row, { key, empty })`:

| Parameter | Type | Description |
|:----------|:-----|:------------|
| `items` | `readonly T[]` | The array to render (typically a signal read: `items()`) |
| `row` | `(item: T, index: number) => html` | The template of each row, or a child component call |
| `key` | `keyof T \| (item: T, index: number) => string \| number` | *(Optional)* What identifies a row's item: the name of one of its properties (`'id'`), or a function of the item |
| `empty` | `html` | *(Optional)* Shown while the array is empty |

The row is an arrow function written in the call, `(item) => html`…`` or `(item, index) => html`…``, that
returns its template directly: the compiler reads the template there. Its parameters are plain names, and the
item has the type of the list's items. A function passed by its name, a body in braces, an item taken apart
(`({ id, name }) => …`) and a parameter with a type or a default value are build errors (THANE010), each with
what to write. A row that reads nothing of its item takes no parameter: ``() => html`<li>…</li>` ``.

The options are written in the call, as an object literal: the compiler reads them there. Anything else as the
third argument, an option `repeat()` does not have, or a fourth argument is a build error (THANE010). The key's
type allows only the item's properties whose values are strings or numbers.

The template the row function returns has exactly one root element; every row is cloned from a static copy of it and updated in place. A row with two root elements, or none, is reported at build time as THANE007, and so is a row that is only a directive (to leave rows out, filter the array), or that has a directive or text beside its element. The `index` argument is the row's current position: bindings that read it are refreshed when rows move or are removed. Event handlers, and bindings that also read another signal, read the row's item and index as they are when they run, after the row has been given a new item or moved.

## Basic Usage

```typescript
import { defineComponent, signal, html, repeat } from 'thane';

export const TodoList = defineComponent(() => {
  const items = signal(['Buy milk', 'Walk dog', 'Write code']);
  return html`<ul>${repeat(items(), (item) => html`<li>${item}</li>`)}</ul>`;
});
```

## Keyed Reconciliation

The key tells the reconciler how to identify items, so that a row is reused across updates. Name the property
that holds it, or, when the item does not hold it directly, give a function of the item:

```typescript
${repeat(users(), (user) => html`<li>${user.name}</li>`, { key: 'id' })}
${repeat(products(), (product) => html`<div class="card">${product().title}</div>`, { key: (product) => product().id })}
```

When the array changes:

- **Same key, same position:** The row stays. The same item changes nothing; another object under the key is written into the row's bindings.
- **Same key, different position:** DOM node is moved (not re-created).
- **New key:** New DOM node is created and inserted.
- **Missing key:** DOM node is removed and its bindings are disposed.

Each key is one item's. Two items with the same key are an error in a development build, and in production only one
row is found again for them; a list put together from pages that can overlap leaves the second one out.

Without a key, rows are keyed by their index: the row at each position is reused and updated with the item now at that position, and rows are only added or removed at the end.

A key that only reads a property, `(item) => item.id`, is read as its name, `'id'`. When every list of an app keys its
rows by a name, a production build leaves the reconciler's code for a key function out, and when no row has an
`index` parameter, its code that keeps each row's position ([Tree-Shaking](../compiler.md#tree-shaking)).

## Empty State

Provide a template to show when the list is empty:

```typescript
${repeat(items(), (item) => html`<li>${item.name}</li>`, { key: 'id', empty: html`<li class="empty">No items found.</li>` })}
```

When the array transitions from empty to non-empty, the empty template is removed and list items are created. When the array becomes empty again, all items are removed and the empty template is shown.

The empty template is static markup with one root element, like a row. It holds no bindings or event handlers; a `${…}` in it, more than one root, or text outside an element is a build error (THANE011).

## Signal Items

When items in the array are signals themselves (the `Signal<Signal<T>[]>` pattern), the render function receives each inner signal. Updates to an individual item's signal update only that item's DOM — without re-rendering the entire list:

```typescript
import type { Signal } from 'thane';

type Product = { id: number; title: string; price: number };

// products is Signal<Signal<Product>[]>
const products = signal<Signal<Product>[]>([
  signal({ id: 1, title: 'Shirt', price: 25 }),
  signal({ id: 2, title: 'Hat', price: 15 }),
]);

html`
  ${repeat(
    products(),
    (product) => html`
      <div>
        <h3>${product().title}</h3>
        <p>$${product().price}</p>
      </div>
    `,
    { key: (product) => product().id, empty: html`<p>No products.</p>` },
  )}
`
```

To update a single product:

```typescript
const target = products().find((p) => p().id === 1);
if (target) target({ ...target(), price: 30 }); // only this item's DOM updates
```

A row follows the item it calls: a binding of the row that calls the item (`product().title` in text, in an
attribute or in a class) is written again when that item's signal is written. So is what the row nests: a
`when()` whose condition calls the item, a list over part of it (`repeat(product().tags, …)`), and the bindings
inside either. Only what changed is written, no other row runs, and the row lets go of the signal when it is
removed. When the list gives a row another signal (a list without a key, or a key that now names another
signal), the row and what it nests follow that one, and let go of the one before. A row that never calls its
item (a list of plain objects) has nothing to follow.

### Signals an Item Holds

An item can be a plain object that holds signals of its own. A binding of the row that calls one follows it, and
writing that signal updates that row alone, without the list being written:

```typescript
type Todo = { id: number; title: string; done: Signal<boolean> };

const todos = signal<Todo[]>([
  { id: 1, title: 'Buy milk', done: signal(false) },
  { id: 2, title: 'Walk dog', done: signal(true) },
]);

html`
  ${repeat(
    todos(),
    (todo) => html`<li class:done=${todo.done()} @click=${() => todo.done(!todo.done())}>${todo.title}</li>`,
    { key: 'id' },
  )}
`
```

The compiler knows `todo.done` for a signal by its type
([Signals, Functions and Their Types](../templates.md#signals-functions-and-their-types)). Each such binding is an
effect of its row ([Functions of Another File](../templates.md#functions-of-another-file)): it follows the signal of
the item the row shows, takes the next item's when the list gives the row another, and is let go with the row. A list
of 1,000 rows with two such bindings a row holds 2,000 effects, so for a large list whose items change one at a time,
prefer items that are signals themselves (above): those rows subscribe without an effect.

## Child Components in Repeat

A row can be a child component call, or hold one:

```typescript
import { ProductCard } from './product-card.js';

html`
  <div class="productGrid">
    ${repeat(
      products(),
      (product) => ProductCard({ product }),
      { key: (product) => product().id, empty: html`<p>No products found.</p>` },
    )}
  </div>
`
```

A prop that reads a signal is live in a row as it is anywhere
([Props That Read a Signal](../components.md#props-that-read-a-signal)). In
`TodoRow({ done: todo.done(), editing: editingId() === todo.id })` both props are: the child follows the signal the
item holds, the component's `editingId`, and the row's item when the list gives the row another, and it stays
mounted. So does a prop that calls an item that is a signal (`Card({ title: product().title })`).

A prop that reads the row's item or index and no signal is a value: `TodoRow({ todo })`, `Card({ title: todo.title })`.
When a row's item changes (a new object under the same key, the item at a position without a key, or a row that
moves, for props that read the index), these props are worked out again, and when one of them is not the value the
child has (`Object.is`), the child is mounted again with them: the old instance is destroyed (its `onDestroy` runs)
and a new one mounts. Props that come out the same keep the instance, so an immutable update that copies every item
re-mounts only the children whose props changed. A value made in the props (`tags: []`, `style: { … }`) is another
value every time: declare it outside the row. This holds wherever the child is in the row: in a `when()` branch of
it, or in a list inside it whose props read the outer row. To keep one instance and update it in place, pass it the
item's signal (the `Signal<Signal<T>[]>` pattern above) and change that signal instead.

A `.map()` of templates or child components in content is not a list: `${products().map((product) => ProductCard({ product }))}`
is a build error (THANE404), and its message is the `repeat()` to write.

## Nested Directives

A row can hold anything a component template can: bindings, event handlers, child components, `when()` and further lists, nested to any depth:

```typescript
${repeat(
  products(),
  (product) => html`
    <div class="card">
      <h3>${product().title}</h3>
      ${when(product().cartCount > 0, html`<span class="badge">${product().cartCount}</span>`)}
    </div>
  `,
  { key: (product) => product().id },
)}
```

A list inside a row reads the outer row's item like any other variable:

```typescript
${repeat(
  categories(),
  (category) => html`
    <section>
      <h2>${category.name}</h2>
      <ul>
        ${repeat(
          category.products,
          (product) => html`<li @click=${open(category.id, product.id)}>${product.title}</li>`,
          { key: 'id', empty: html`<li>No products yet.</li>` },
        )}
      </ul>
    </section>
  `,
  { key: 'id' },
)}
```

## Fast-Path Optimizations

What the reconciler does for common operations:

| Scenario | Optimization |
|:---------|:-------------|
| Array cleared (0 new items) | All cleanups run, then the container is emptied in one operation when it holds nothing but the list; otherwise the rows are removed one by one and the container's other content stays |
| Array populated from empty | Rows without per-row cleanups are cloned and inserted sixteen at a time |
| Items added at the end, at the start or in the middle | Only the new rows are created: the rows before and after the change are recognised from both ends and left as they are |
| Items removed | Only their rows are removed, for the same reason |
| Same keys, different order | DOM nodes are moved, not recreated: two for a swap, one when a row goes to another place |
| No key of the old items left | The rows are cleared and the new ones created, as for an empty list |

## Full Example — Product Grid

From the [e-commerce app](../examples/e-commerce-app.md):

```typescript
import { defineComponent, html, repeat } from 'thane';
import type { Signal } from 'thane';
import type { AppStateProduct } from '../../models/app-state.models.js';
import { ProductCard } from '../ProductCard/ProductCard.js';
import styles from './ProductGrid.module.css';

type ProductGridProps = {
  products: Signal<AppStateProduct>[];
};

export const ProductGrid = defineComponent<ProductGridProps>(({ props }) => ({
  template: html`
    <div class="productGrid">
      ${repeat(props.products, (product) => ProductCard({ product }), {
        key: (product) => product().id,
        empty: html`<p>No products found.</p>`,
      })}
    </div>
  `,
  styles,
}));
```

← [Back to Directives](README.md) · [Back to Docs](../README.md)
