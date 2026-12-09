# Known Limitations

This page documents current constraints, browser requirements, and by-design decisions in Thane.

## Open Reactivity Findings

A binding follows the signals the compiler sees it read, told from functions by their types
([Signals, Functions and Their Types](templates.md#signals-functions-and-their-types)), and one that calls a
function of another file follows what is read as it runs
([Functions of Another File](templates.md#functions-of-another-file)). These are the patterns where it does not follow one
yet, or where a mistake is not reported yet. They are open, not by design. Each has a test under its number
(`e2e/tests/findings.spec.ts`, `src/runtime/findings.test.ts`, `src/compiler/findings.test.ts`), written as an
expected failure until its fix is in.

| Finding | What you write | What happens today | What will fix it |
| :------ | :------------- | :----------------- | :--------------- |
| 9 | Two loads started one after the other, each ending in `.then((value) => result(value))`, and the first answers last | The older answer replaces the newer one ([No Async Component Setup](#no-async-component-setup)) | Async computeds, which drop an answer that is no longer the latest |
| 10 | A load whose promise rejects, with the state set in `.then()` only | The page stays on "loading"; the failure shows only as an uncaught error in the console | A `failed` branch next to the loaded one |
| 11 | `doubled(5)`, where `doubled` is a `computed` | The type check prints `TS2554: Expected 0 arguments, but got 1`, and `thane build` still exits 0 with a bundle. `thane typecheck` and `thane build --strict-type-check` exit 1 | A build error that names the computed, and type errors that fail every build |

Finding 4 is the case that works (a helper over a signal of the same file). These are fixed:

- Finding 1: `const name = user().name;` in the setup, then `${name}`, showed the first value and never updated,
  and the build said nothing. A variable holds what it was given, so this is now a build error that says what to
  write instead: `${user().name}`, or a `computed` ([THANE417](lint-rules.md#thane417)).
- Finding 2: `${Child({ label: count() > 5 ? 'big' : 'small' })}`, where the child shows `${props.label}`, gave the
  child the first value, and it never updated. A prop that reads a signal now stays live
  ([Props That Read a Signal](components.md#props-that-read-a-signal)).
- Finding 3: `const total = () => price() * 3`, with `price` imported from a store module, and `${total()}` never
  updated. The compiler now knows `price` for a signal by its type, and the binding follows it
  ([Signals, Functions and Their Types](templates.md#signals-functions-and-their-types)).
- Finding 5: `${fmt(price())}`, where the imported `fmt` reads `currency()` itself, did not follow `currency`. The
  binding now follows what is read as it runs
  ([Functions of Another File](templates.md#functions-of-another-file)).
- Finding 6: `${priceLabel()}`, where `priceLabel` is an imported plain function, threw
  `TypeError: priceLabel.subscribe is not a function` as the component mounted. The compiler now knows it for a
  function by its type, and the binding follows what it reads as it runs.
- Finding 7: effects and computeds of a destroyed component kept running.
- Finding 8: an effect ran once for each signal a `batch` changed. It runs once
  ([When an Effect Runs Again](signals.md#when-an-effect-runs-again)).
- Finding 12: a signal written inside a `computed`'s function was accepted, and the write happened whenever
  something read the computed. It is now a build error ([THANE418](lint-rules.md#thane418)), and a write that a
  function the computed calls makes is an error in a development build
  ([A Computed Writes No Signal](signals.md#a-computed-writes-no-signal)).

## Compiler Constraints

### `html` Templates Inside Others

An `html` template inside another is compiled where it is the whole `${…}`, a directive argument, a branch of a
ternary, an `&&` or a `.map()` row in content, or a child component's prop (a slot). Anywhere else, such as an argument of your own function, it would
be a plain value (THANE404). A ternary with a template on one side and text on the other is a build error too.

### Unique Selectors

A component's selector is the class of its host element, which scopes its styles and names it for hot updates, so the selectors of an app's components differ: two components with one selector (two explicit selectors alike, or two components declared under one name in different files, each with the selector derived from it) fail the build (THANE013). Give one of them another name or a selector of its own. A private component counts too: two files that each declare a `Row` of their own need one of them renamed. A child component call, `${Card({ … })}`, is resolved through the file's own declarations and imports, so two components with one name in different files are never confused for each other.


### One Return Object per Setup

A setup function returns one object (THANE412). The compiler builds one static template per component, so an early `return { template: … }` in a branch cannot work. Choose in the template instead, with `when()` or a ternary.

### Hot Updates Keep Signals by Name

`thane dev` swaps a changed component file in the open page, and each swapped instance keeps its state by name: a
signal its setup declares with `const` at the top level starts from the value of the old instance's signal of that
name, and so does a signal the file declares at its top level. The children a swapped component mounts as it mounts take
their old children's state, matched by selector in the order they were on the page. A store (any module) that runs again
because it changed keeps its top-level `const` signals the same way.

What starts again: a signal declared with `let`, or inside a function or a block; a signal whose value is now of
another type (`signal(0)` changed to `signal('')`); and a child that is new, or that moved before another of its
selector. A `computed()` computes again, an `effect()` runs again, and `onMount` is called again; so does
whatever else a module that runs again does at its top level (a listener it adds to `window` is added again), except
`registerGlobalStyles()`, whose sheets replace the ones the module registered before. To start a signal again, rename
it, or reload the page. A change that reaches the entry reloads the page ([CLI](cli.md#thane-dev)).

### `const` Required for Components and Templates

- Components must be declared with `const` (THANE408)
- `html` and `css` tagged templates must be assigned to `const` (THANE403)
- Components must use named exports, never default exports (THANE400)

### No Conditional Template Variables

A template variable is one template: `const body = ok ? html`…` : html`…`` is a build error (THANE405). Choose in
the template instead, where a ternary of templates is compiled as `when()`: `${ok ? html`…` : html`…`}`
([JavaScript Control Flow](templates.md#javascript-control-flow)).

### User IDs

Your `id` attributes are kept on every element, bound or not. The compiler adds no ids of its own and never uses one to find an element. Inside `repeat()` rows an `id` is repeated on every row, so prefer `data-*` attributes there.

A comment written like one of the compiler's own markers (`<!--b0-->`) is reported as THANE009 when the compiler uses that name in the same template; change or remove it.

### One Root Element per Repeat Row

Every `repeat()` row is cloned from one element and moved, updated and removed by that element, so a row template must have exactly one root element. A row such as `(item) => html\`<dt>${item.term}</dt><dd>${item.def}</dd>\`` is reported at build time as THANE007; wrap the pair in a single element instead. A row that is only a directive (a `when()` or a nested `repeat()`) is THANE007 as well. A row that is a child component call, `(item) => Card({ item })`, has no markup of its own and is not affected.

For the same reason a row's root element cannot carry `when()` (THANE008): filter the list, or put the `when()` on an element inside the row.

Inside the row, anything a component template can hold works, at any depth: bindings, event handlers, child components, `when()` and further lists. A ref names one element, so a row cannot hold one (THANE016).

### Empty Templates Are Static

The empty template of a `repeat()`, its third argument, is inserted as written, as one element: it holds no bindings or event handlers. An empty template with a `${…}`, more than one root, or text outside an element is a build error (THANE011). For an empty state that changes, put a `when()` next to the list.

### Whitespace Between Elements

Whitespace-only text between two tags that holds a line break is removed from compiled templates: two elements written on separate lines render without a space between them, where a browser would show one. Write them on one line (`<b>x</b> <i>y</i>` keeps its space), put the space inside one of the elements, or write it as `&#32;`. See [Templates](templates.md#whitespace).

## Runtime Constraints

### Light DOM Only

Thane uses Light DOM exclusively — no Shadow DOM. This means:

- Parent styles **cascade into** child components
- Standard CSS specificity rules apply across component boundaries
- Style isolation depends on auto-scoped CSS class selectors, not shadow boundaries

### CSS Nesting Required

Scoped styles depend on native CSS Nesting (the `&` selector). This sets the minimum browser versions:

| Chrome | Firefox | Safari | Edge |
| :----: | :-----: | :----: | :--: |
|  120+  |  117+   | 17.2+  | 120+ |

Older browsers will not render scoped styles correctly.

### Modern Browsers Only

Thane targets modern browsers and uses APIs without polyfills:

- `adoptedStyleSheets` for style management
- `CSSStyleSheet.replaceSync()` for style injection
- `queueMicrotask` for async error surfacing
- `HTMLTemplateElement` for template cloning
- CSS Nesting for scoped styles

### No Async Component Setup

The `defineComponent()` setup function must be synchronous. It cannot be `async` and cannot `await` promises. Data fetching and other async work starts in `onMount` and writes its result to a signal:

```typescript
// ❌ Not allowed
export const Page = defineComponent(async () => {
  const data = await fetch('/api/data').then((res) => res.json());
  return html`<div>${data}</div>`;
});
```

```typescript
// ✅ Start the request in onMount
export const Page = defineComponent(() => {
  const data = signal(null);

  return {
    template: html`<div>${data()}</div>`,
    onMount: () => {
      fetch('/api/data')
        .then((res) => res.json())
        .then((d) => data(d));
    },
  };
});
```

That is enough for one request that succeeds. Written like this, it does not handle two things
([Open Reactivity Findings](#open-reactivity-findings), 9 and 10):

- **An older response that arrives last.** When a second request starts before the first has answered (another
  id, another search), each `.then()` writes the signal when its own response arrives. If the first response is
  the slower one, it is written last, and the page shows the older data.
- **A failed request.** A rejected promise skips `.then()`, so the signal keeps its value, a "loading" state
  stays for ever, and the failure shows only as an uncaught error in the console.

Until the framework handles both, a load that can run more than once counts its requests and has a `.catch()`:

```typescript
const data = signal<Item | null>(null);
const status = signal<'loading' | 'ready' | 'failed'>('loading');
let latest = 0;

const load = (id: string) => {
  const request = ++latest;
  status('loading');
  fetch(`/api/items/${id}`)
    .then((res) => res.json())
    .then((item: Item) => {
      if (request !== latest) return; // a newer request has started: drop this answer
      data(item);
      status('ready');
    })
    .catch(() => {
      if (request === latest) status('failed');
    });
};
```

### Single Router Instance

Only one router instance is supported. Calling `mount()` with `routes` a second time logs a warning and is ignored.

### Circular Signal Dependencies

Cycles are detected in development builds only: when subscribers keep setting each other's signals, a development build stops the cycle with an error after 500 rounds. A production build has no check, so there a cycle that never settles ends in a stack overflow (`RangeError: Maximum call stack size exceeded`), and afterwards later writes may never be notified. See [Signals](signals.md#circular-dependencies).

### A Signal Notified Twice in One Cascade

When a cascade has several signals waiting, they are notified one after the other. A signal that one of the earlier ones sets again is notified at once, with its new value, and then once more in its own turn, with the same value. A subscriber that must run once per change can compare the value with the one it saw last.

## Missing Features

These features are **not currently supported**:

| Feature                           | Status                                                      |
| :-------------------------------- | :---------------------------------------------------------- |
| Shadow DOM                        | By design — Light DOM only                                  |
| SSR / Server-Side Rendering       | Not supported                                               |
| Context / Provide / Inject        | Not available — use module-level signals for shared state   |
| Async component setup             | Not supported — use `onMount` for async work                |
| Multiple router instances         | Not supported — single-instance only                        |
| Animated route transitions        | Not built-in                                                |

## Production Build Behavior

### `console.*` Stripping

Production builds (`thane build --prod`) strip all `console.*` calls by default. Override with `--no-drop-console` if needed.

### `debugger` Stripping

Production builds strip `debugger` statements by default. Override with `--no-drop-debugger`.

### Source Maps

Source maps are **disabled** in production builds by default. Enable with `--sourcemap`.

## Dev Server Requirement

The `thane dev` command requires the **Bun** runtime. Running it with Node.js produces an error:

```
Error: Thane CLI requires the Bun runtime.
```

Install Bun from [bun.sh](https://bun.sh).

## Router Constraints

### No Root-Level Parameters

Route patterns starting with `/:param` are rejected at runtime. Every route must begin with a static segment:

```typescript
// ❌ Rejected
'/:slug': { component: () => import('./pages/page.js') },

// ✅ Allowed
'/pages/:slug': { component: () => import('./pages/page.js') },
```

### Route Type Generation

Type-safe routing requires running `thane dev`, `thane build`, or `thane types` at least once to generate the `.thane/types/router/` type definitions. Until then, `route.params` is typed as `Record<string, string>` and `navigate()` accepts any string.

A page's `route.params` are typed through its explicit selector, which the route types map to the page's route: a
page whose selector is derived from its name reads them as `Record<string, string>`.

← [Back to Docs](README.md)
