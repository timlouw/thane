# Known Limitations

This page documents current constraints, browser requirements, and by-design decisions in Thane.

## Reactivity Findings

A binding follows the signals the compiler sees it read, told from functions by their types
([Signals, Functions and Their Types](templates.md#signals-functions-and-their-types)), and one that calls a
function of another file follows what is read as it runs
([Functions of Another File](templates.md#functions-of-another-file)). The findings are the patterns where a binding
did not follow a signal, or where a mistake was not reported. Each has a test under its number
(`e2e/tests/findings.spec.ts`, `src/runtime/findings.test.ts`, `src/compiler/findings.test.ts`) that asserts what
is right, and none of them is open.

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
- Finding 9: two loads started one after the other, each ending in `.then((value) => result(value))`, and the
  first answered last: the older answer replaced the newer one. A value that is loaded is now an async computed,
  `computed(async (signal) => …)`, whose newest run wins: the run it overtakes is aborted, and none of that run's
  code after its `await` runs ([AS-3](reactivity-rules.md#as-3)). The load as it was written, a signal set in
  `.then()`, is now a build error ([THANE423](lint-rules.md#thane423)).
- Finding 10: a load whose promise rejected, with its state set in `.then()` only, left the page on "loading", and
  the failure showed only as an uncaught error in the console. An async computed that `when()` shows has a
  `failed` template beside what it loaded ([AS-7](reactivity-rules.md#as-7)), and the build refuses one whose
  failure nothing shows ([THANE420](lint-rules.md#thane420)). The state set in `.then()` is a build error as well
  ([THANE423](lint-rules.md#thane423)).
- Finding 5: `${fmt(price())}`, where the imported `fmt` reads `currency()` itself, did not follow `currency`. The
  binding now follows what is read as it runs
  ([Functions of Another File](templates.md#functions-of-another-file)).
- Finding 6: `${priceLabel()}`, where `priceLabel` is an imported plain function, threw
  `TypeError: priceLabel.subscribe is not a function` as the component mounted. The compiler now knows it for a
  function by its type, and the binding follows what it reads as it runs.
- Finding 7: effects and computeds of a destroyed component kept running.
- Finding 8: an effect ran once for each signal a `batch` changed. It runs once
  ([When an Effect Runs Again](signals.md#when-an-effect-runs-again)).
- Finding 11: `doubled(5)`, where `doubled` is a `computed`, wrote nothing. The type check printed
  `TS2554: Expected 0 arguments, but got 1`, and `thane build` still made a bundle. It is now a build error that
  names the computed and the signal to write instead ([THANE419](lint-rules.md#thane419)), and every other type
  error fails the build too ([`thane build`](cli.md#thane-build)).
- Finding 12: a signal written inside a `computed`'s function was accepted, and the write happened whenever
  something read the computed. It is now a build error ([THANE418](lint-rules.md#thane418)). A write that a
  function the computed calls makes is an error in a development build
  ([A Computed Writes No Signal](signals.md#a-computed-writes-no-signal)), and is still made in a production
  build: it is the last of the open mistakes below.

### Mistakes the Build Does Not Report

Running the programs that ReactiveScript's checker refuses
([ReactiveScript's Rejected Programs, in Thane](benchmarks/reactivescript-scenarios.md)) found mistakes that Thane
builds without a word. These are open. Each has a test in `e2e/tests/scenarios.spec.ts` that asserts what would be
right and is marked as an expected failure:

- A `failed` template that tests the class of the error, `` when(user.error() instanceof NotFound, html`…`) ``,
  shows nothing for a failure of another class. [THANE420](lint-rules.md#thane420) asks that a failure is shown,
  and does not know which failures a template has a place for. Show something for any error, and the classes the
  template knows inside that.
- `likes.optimistic((likes() ?? 0) + 1)`: an optimistic value that is worked out from a read of the computed is
  one value, and it stays over a newer value that loads while the action waits. The function form,
  `likes.optimistic((n) => (n ?? 0) + 1)`, is applied over each value that loads
  ([AC-3](reactivity-rules.md#ac-3)).
- `const email = signal(form().email)` reads `form` once, and nothing says so. `linked(() => form().email)` follows
  it ([SG-4](reactivity-rules.md#sg-4)), and `untrack()` around the read says that once is meant.
- Two computeds that read each other, with their types written (the type check refuses them without), throw
  `ReferenceError: Cannot access 'b' before initialization` when the component is mounted. The message is
  JavaScript's, and does not say that the two read each other.
- A computed that calls a function which writes a signal builds. [THANE418](lint-rules.md#thane418) reads the
  computed's own function, and not the functions it calls. A development build throws when the computed runs, with
  a message that names the computed; a production build makes the write.

## Compiler Constraints

### `html` Templates Inside Others

An `html` template inside another is compiled where it is the whole `${…}`, an argument of `when()` or `repeat()`,
or a child component's prop (a slot). Anywhere else, such as an argument of your own function, it would be a plain
value (THANE404). So it is in a ternary, after `&&` and in a `.map()`: a conditional is `when()` and a list is
`repeat()`, and the message prints the one to write.

### Unique Selectors

A component's selector is the class of its host element, which scopes its styles and names it for hot updates, so the selectors of an app's components differ: two components with one selector (two explicit selectors alike, or two components declared under one name in different files, each with the selector derived from it) fail the build (THANE013). Give one of them another name or a selector of its own (a page, whose first argument is its route's pattern, another name). A private component counts too: two files that each declare a `Row` of their own need one of them renamed. A child component call, `${Card({ … })}`, is resolved through the file's own declarations and imports, so two components with one name in different files are never confused for each other.


### One Return Object per Setup

A setup function returns one object (THANE412). The compiler builds one static template per component, so an early `return { template: … }` in a branch cannot work. Choose in the template instead, with `when()`.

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
- A component is exported where it is declared, `export const Name = defineComponent(…)`: `export default defineComponent(…)` has no name to derive a selector from (THANE400)

### No Conditional Template Variables

A template variable is one template: `const body = ok ? html`…` : html`…`` is reported (THANE405, a warning by default). Choose in
the template instead, with `when()`: `${when(ok, html`…`, html`…`)}`.

### User IDs

Your `id` attributes are kept on every element, bound or not. The compiler adds no ids of its own and never uses one to find an element. Inside `repeat()` rows an `id` is repeated on every row, so prefer `data-*` attributes there.

A comment written like one of the compiler's own markers (`<!--b0-->`) is reported as THANE009 when the compiler uses that name in the same template; change or remove it.

### One Root Element per Repeat Row

Every `repeat()` row is cloned from one element and moved, updated and removed by that element, so a row template must have exactly one root element. A row such as `(item) => html\`<dt>${item.term}</dt><dd>${item.def}</dd>\`` is reported at build time as THANE007; wrap the pair in a single element instead. A row that is only a directive (a `when()` or a nested `repeat()`) is THANE007 as well: filter the list, or put the `when()` inside the row's element. So is a directive or text beside the row's element, which belongs inside it. A row that is a child component call, `(item) => Card({ item })`, has no markup of its own and is not affected.


Inside the row, anything a component template can hold works, at any depth: bindings, event handlers, child components, `when()` and further lists. A ref names one element, so a row cannot hold one (THANE016).

### Empty Templates Are Static

The empty template of a `repeat()`, its `empty` option, is inserted as written, as one element: it holds no bindings or event handlers. An empty template with a `${…}`, more than one root, or text outside an element is a build error (THANE011). For an empty state that changes, put a `when()` next to the list.

### Whitespace Between Elements

Whitespace-only text between two tags that holds a line break is removed from compiled templates: two elements written on separate lines render without a space between them, where a browser would show one. Write them on one line (`<b>x</b> <i>y</i>` keeps its space), put the space inside one of the elements, or write it as `&#32;`. See [Templates](templates.md#whitespace).

### An Attribute Binding Never Removes Its Attribute

`name=${value}` writes the attribute when the value changes and never takes it away. `null`, `undefined` and
`false` are written as those words: `title=${note() ?? null}` gives `title="null"`, and the build says nothing,
because the type check lets `null` and `undefined` pass in a tag. What to write instead:

- where the attribute has a value for "not", that value: `aria-current=${on() ? 'true' : 'false'}`;
- for a class, `class:name=${condition}`;
- for an attribute that has to be absent, the element in a `when()`, once with it and once without.

The form and state attributes are written as DOM properties and are not concerned: `disabled=${false}` enables and
`hidden=${false}` shows ([Attribute Bindings](templates.md#attribute-bindings)).

## Runtime Constraints

### Light DOM Only

Thane uses Light DOM exclusively — no Shadow DOM. This means:

- Parent styles **cascade into** child components
- Standard CSS specificity rules apply across component boundaries
- Style isolation depends on auto-scoped CSS class selectors, not shadow boundaries

### Minimum Browser Versions

Thane builds for these browsers, the first with native CSS Nesting, which a component's stylesheet may use for a
rule inside a rule (the `&` selector):

| Chrome | Firefox | Safari | Edge |
| :----: | :-----: | :----: | :--: |
|  120+  |  117+   | 17.2+  | 120+ |

Scoping itself does not need nesting: each selector is prefixed with the component's class. In an older browser the
nested rules of a stylesheet do not apply. `--target` builds for other browsers ([CLI](cli.md#cli-options)).

### Modern Browsers Only

Thane targets modern browsers and uses APIs without polyfills:

- `adoptedStyleSheets` for style management
- `CSSStyleSheet.replaceSync()` for style injection
- `queueMicrotask` for async error surfacing
- `HTMLTemplateElement` for template cloning
- CSS Nesting, for a stylesheet that nests its rules

### No Async Component Setup

The `defineComponent()` setup function must be synchronous. It cannot be `async` and cannot `await` promises. What a component loads is an async computed, which its setup creates and its template reads ([Async Data](async.md)):

```typescript
// ❌ Not allowed
export const Page = defineComponent(async () => {
  const data = await fetch('/api/data').then((res) => res.json());
  return html`<div>${data}</div>`;
});
```

```typescript
// ✅ An async computed, which `when()` shows: what it loaded, what shows until then, and what shows when it fails
export const Page = defineComponent(() => {
  const data = computed(async (signal) => {
    const response = await fetch('/api/data', { signal });
    return (await response.json()) as Data;
  });

  return html`
    ${when(data, (loaded) => html`<div class:busy=${loaded.loading()}>${loaded().title}</div>`, {
      loading: html`<p>Loading…</p>`,
      failed: html`<p>${data.error()?.message} <button @click=${data.reload()}>Try again</button></p>`,
    })}
  `;
});
```

A load written by hand, a request started in `onMount` whose `.then()` writes a signal, is a build error
([THANE423](lint-rules.md#thane423)), because it gets two things wrong:

- **An older response that arrives last.** When a second request starts before the first has answered (another
  id, another search), each `.then()` writes the signal when its own response arrives. If the first response is
  the slower one, it is written last, and the page shows the older data. An async computed drops it
  ([AS-3](reactivity-rules.md#as-3)).
- **A failed request.** A rejected promise skips `.then()`, so the signal keeps its value, a "loading" state stays
  for ever, and the failure shows only as an uncaught error in the console. An async computed's `loading()` ends,
  its `error()` holds what was thrown ([AS-4](reactivity-rules.md#as-4)), and `when()` shows its `failed` template
  ([AS-7](reactivity-rules.md#as-7)).

### Single Router Instance

An app has one router. Calling `mount()` with `routes` while an earlier such mount is still there throws in a development build, before anything is mounted (`[thane] The router is already started: destroy the first mount before mounting routes again.`). A production build leaves the check out, as it does the other development checks: no second router starts, and the first goes on.

### Circular Signal Dependencies

Cycles are detected in development builds only: when subscribers keep setting each other's signals, a development build stops the cycle with an error after 500 rounds. A production build has no check, so there a cycle that never settles ends in a stack overflow (`RangeError: Maximum call stack size exceeded`), and afterwards later writes may never be notified. See [Signals](signals.md#circular-dependencies).

### Signals Made in a Computed Are Made Again

A computed's function can run again without a change in what it reads: a read while subscribers run computes
again when any signal was written since. A signal made in that function is then made again with its first value,
and a write to the one before it is lost, with nothing reported:
`computed(() => items().map((item) => signal(item)))` is the form to avoid. Signals are made once, where their
values arrive: in a setup, in a store module, or in the function of the async computed that loads them. See
[A Computed Makes No Signals](signals.md#a-computed-makes-no-signals).

### A Signal Notified Twice in One Cascade

When a cascade has several signals waiting, they are notified one after the other. A signal that one of the earlier ones sets again is notified at once, with its new value, and then once more in its own turn, with the same value. A subscriber that must run once per change can compare the value with the one it saw last.

## Missing Features

These features are **not currently supported**:

| Feature                           | Status                                                      |
| :-------------------------------- | :---------------------------------------------------------- |
| Shadow DOM                        | By design — Light DOM only                                  |
| SSR / Server-Side Rendering       | Not supported                                               |
| Context / Provide / Inject        | Not available — use module-level signals for shared state   |
| Async component setup             | Not supported — load data with an async computed            |
| Multiple router instances         | Not supported — single-instance only                        |

## Production Build Behavior

### `console.*` Stripping

Production builds (`thane build --prod`) strip all `console.*` calls by default. Override with `--no-drop-console` if needed.

### `debugger` Stripping

Production builds strip `debugger` statements by default. Override with `--no-drop-debugger`.

### Source Maps

Source maps are **disabled** in production builds by default. Enable with `--sourcemap`.

## Bun Required

Every `thane` command requires the **Bun** runtime. Running one with Node.js produces an error:

```
Error: Thane CLI requires the Bun runtime.
```

Install Bun from [bun.sh](https://bun.sh).

## Router Constraints

### No Root-Level Parameters

A route pattern that starts with `/:param` is refused: the type of `defineRoutes()` does not accept it, so the build fails, and `defineRoutes()` throws when it runs. Every route must begin with a static segment:

```typescript
// ❌ Rejected
'/:slug': { component: () => import('./pages/page.js') },

// ✅ Allowed
'/pages/:slug': { component: () => import('./pages/page.js') },
```

### Route Type Generation

Type-safe routing requires running `thane dev`, `thane build`, or `thane types` at least once to generate the `.thane/types/router/` type definitions. Until then, `navigate()` accepts any string, `definePage()` accepts any pattern, and a page's `route.search` has no values. A page's `route.params` is typed from its pattern either way.

### One Page, One Route

A page defined with `definePage()` is mounted at its own pattern, because its `route` is typed from it. Two routes
that show the same thing each have a page, and both pages call one component, which is given what it needs of the
route as props. A component that reads no route (`defineComponent()`) goes into any number of routes.

← [Back to Docs](README.md)
