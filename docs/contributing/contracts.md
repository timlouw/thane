# Contracts

Compiled components call helpers in the runtime, so the compiler and the runtime of one Thane version must agree on the helpers' names, their signatures and the markup conventions of compiled templates. This page describes that contract and how it is kept.

## Structure

```
src/contracts/
  index.ts                    # Barrel re-exports
  compiler/
    kinds.ts                  # Binding kinds (compiler-internal types)
    generated-artifacts.ts    # What the code generator returns for a component's bindings
  runtime/
    internal-helpers.ts       # RUNTIME_HELPER, HOT_RUNTIME_HELPER: every helper compiled code imports; the package entry names
  syntax/
    framework-functions.ts    # FRAMEWORK_FN: html, css, signal, when, … — names the compiler and linter recognise; BIND_PROPERTIES and WHEN_STATES, the names a `bind:` and an async computed's `when()` take; OPTIMISTIC_MEMBER, the member an action's function calls on an async computed
```

What holds the compiler and the runtime together is `RUNTIME_HELPER` and two tests:

- The compiler emits and imports every runtime helper through `RUNTIME_HELPER` (`BIND_FN` in `src/compiler/utils/constants.ts` is the same object), from `INTERNAL_RUNTIME_SPECIFIER` (`thane/runtime`).
- `src/runtime/internal-contract.test.ts` checks that `thane/runtime` exports a helper under every `RUNTIME_HELPER` name.
- A helper that only a `thane dev` build's compiled code calls is in `HOT_RUNTIME_HELPER`, and is imported from `HOT_RUNTIME_SPECIFIER` (`thane/runtime/hot`, `src/runtime/hot-exports.ts`): `__hotGlobalStyles` and `__hotSignal`. The same test checks that the entry exports exactly those names. No built app imports the entry, so its files are in no production bundle.
- `src/compiler/plugins/reactive-binding-compiler/contract-conformance.test.ts` builds components and checks that the compiled output calls the helpers by those names; `helper-imports.test.ts` checks that a component imports exactly the helpers its code calls.

The runtime imports nothing from `src/contracts/`: the bundler does not inline object properties, so an import would cost bytes in every app. The runtime writes the helper names itself, and the tests keep the two sides in step.

## The compiled-output contract

Compiled components and the runtime of the same Thane version agree on these calls. Pre-compiled
components must be rebuilt with the matching version.

- `__registerComponent(selector, setup, template)` / `__registerComponentLean(selector, setup, template)`
  return `{ __f(target, props?, route?) → destroy }` (the route is the router's, for the page it mounts). The factory clones `template`, lists the clone's elements
  (`querySelectorAll('*')`, before the clone is inserted, because the target may hold other nodes),
  appends the clone to `target` and calls the setup result's `__b(ctx, elements, cleanups)`. `destroy()` runs the
  cleanups; the host element stays, for whoever mounted the component to remove. `__registerComponent`
  also owns what the setup and `onMount` create (computeds, linked signals, effects, `onCleanup()` functions) and disposes them
  when the instance is destroyed, after `onDestroy`; the compiler emits it for a setup that may create one.
- Cleanups: what makes bindings is given an array, and adds to it a function for each thing that ends with them
  (a subscription, a child's `destroy`, a branch). The runtime makes the array and calls what is in it, in order,
  once. The component's binding function, a `when()` branch's and a fragment's are all of this one form, and a
  parameter that one of them does not read is left out where it is the last.
- `__b(ctx, elements, cleanups)`: the component's binding function. `elements[i]` is the template's
  i-th element in document order; compiled code reaches every node it binds by that position or by a
  path from it, never by id. Inside a `when()` branch, the branch initializer reaches
  its nodes by path from the branch's first node, and a row factory from the row's element.
- Compiled templates carry no generated id. A text binding writes the text node that follows an empty
  comment (`<!---->`); a list's rows go before its anchor, an empty comment; a child component's host
  element is in the template where the child was written, or, where the browser's parser would not keep
  an element there (directly in a table row, inside svg), an empty comment that the compiled code
  replaces with a host it creates.
- `__bindIf(start, end, signals, shown, markup, bind) → stop`: one branch of a `when()`. The branch
  is everything between the comment anchors `start` and `end` (a `when()` with two branches has three
  anchors, its branches share the middle one), with any number of root nodes. Whatever is between them when the
  binding starts is the pre-rendered branch. `shown()` says whether the branch is in the page, and is asked again
  when one of `signals` changes; a condition that only reads a signal is that signal. Show inserts a copy of
  `markup`, which is parsed once, before `end`; hide removes every node between the anchors, then runs the branch's cleanups.
  `bind(first, cleanups)` receives the branch's first node.
- `__list(rows, anchor, create, key, trackIndex?) → show(items)`: the rows of a `repeat()`, which stand before
  `anchor`, a comment. `rows` is an empty array of the compiled code's, which the list keeps equal to the rows on
  the page, in their order; `key` is the key property's name, a key function, or `(_, i) => i` when the list has no
  key; `trackIndex` is for rows that read their index. A row is one object, with the name of each field written
  in full: `{ el, value, key, i?, update(item, index, row), cleanups?, … }`. It is made whole, with its key, and
  holds what the row's update compares with (`p0`…) and the text nodes it writes (`t0`, `c0`…). `i` is there
  only with `trackIndex`, and `cleanups` only where rows own something.
- `create` is made by one of two helpers. `__batchRows(row, bind)` is for rows that own nothing: they are cloned
  from `row` sixteen at a time, each made with `bind(el, item, index)`, and inserted together. For rows with
  cleanups it is `__eachRow(make)`, whose `make(item, index, before)` clones, inserts and binds one row. An app
  bundles only the one its lists use.
- What else a list needs, each a helper that only an app with a use for it bundles: `__endRows(rows)` runs what
  the rows own when the component goes; `__empty(anchor, make, show)` is `show` with the list's `empty` element in
  the page while there is no item; `__rowOf(rows, container, node)` is the row an event happened in, for the one
  listener a list has per event; `__select(rows, signal, write)` is a binding that compares a signal with the row's
  key, as one subscription for the list.
- `__T(html) → HTMLTemplateElement`: builds a compiled template (a component's, a row's, a list's empty
  template).
- `__tf(html)` is `__T` for a template whose markup is SVG or MathML, which the compiler writes inside an
  `<svg _>` or a `<math _>` of its own: the outer element is taken off. `__bf(bind)` does the same for a
  `when()` branch, around its `bind`. An app without such a template bundles neither.
- `__at(el, name, value)`: writes the attribute a binding gives. `null` and `undefined` remove it; anything else
  is written as text, `true` and `false` as those words.
- `__sv(select, value)`: writes the value of a `<select>` whose options a binding makes, and writes it again when they
  change, which it learns from a `MutationObserver`. A select with all its options in the template has a plain write.
- An exported fragment (`` export const Badge = html`…` ``) compiles to `{ t, b? }`: `t` its template, `b(ctx,
  elements, cleanups)` its binding function, which reaches its nodes in the copy (`ctx.root`, `elements` as for
  `__b`), calls `ctx.place()` to insert the copy, then binds. `__mf(anchor, fragment) → cleanup` mounts a copy
  before `anchor`, a comment that stays; the nodes are removed with the template around them. A template a parent
  passes to a child as a prop (a slot) compiles to the same `{ t, b? }`, bound in the parent, and the child mounts it
  with `__mf`, which takes `undefined` for a slot the parent left out.
- `__rc(component, host, props) → { u, d }` mounts a child whose props are given
  again, one of a list row whose props read the row, or one whose props spread a value that reads a signal:
  `u(props)` mounts it again when one of them is not the value it has (`Object.is`), `d()` destroys it;
  `__sig` = `signal`; `mountComponent(component, target?, props?)`.
- `__styles(selector, text, scope?)` adds a component's stylesheet to the page, once for a selector. The compiled
  setup calls it where it returns `styles`: `styles: __styles('ui-card', '.ui-card .title{…}')`, with a text that the
  build has scoped. A development build, and any build for a stylesheet it does not know whole, passes the text as it
  is with `__scopeStyles`, which scopes it. An app without such a stylesheet does not bundle that.
- A component's `onMount` runs when its factory has bound the copy. A row goes into the document before the
  components in it are mounted, and a list's container stays there while its rows are created, so an `onMount` finds
  its element in the document. A container that holds nothing but an empty list is moved onto its own place with
  `moveBefore` before a hundred rows or more go in: the browser then lays the rows out faster, and the focus, an open
  dialog and a running animation stay. It is never taken out with `remove()`, which ends all three.
- `__track(fn) → dispose`: the update of a binding that is followed as it runs: one whose expression calls a
  function the compiler cannot read (one of another module, a function prop, a value the setup was given), or
  reads a signal through a value that changes. It is an `effect` that no setup and no running effect owns: `fn`
  runs now and when a signal it read has changed, and only `dispose` ends it, which the compiled code keeps among
  the cleanups of the component, the branch or the row. A `when()` or a `repeat()` over such an expression gets a
  signal of its own (`__sig()`), which a `__track` writes and `__bindIf` or the list's subscription
  reads, and so does a child's prop over one. An app without such a binding does not bundle it.
- A child's props. A prop whose value reads a signal is passed as a getter, and what the props follow is passed
  under `__pk`, a symbol: `{ get label() { return count() > 5 ? 'big' : 'small'; }, [__pk]: count }`.
  `__any(...signals)` is several signals as one thing to subscribe to. A prop that is followed as it runs, or that
  reads the item or index of a list row, is kept in a signal of the parent's that a `__track` writes, and the getter
  reads that signal. In the child, `__pf(props)` gives what is under `__pk`, or something that never calls back
  (plain props, those of `mount()`): the binding function of a component with a binding that reads a prop as a
  value declares it once (`const _pf = __pf(_ctx.props)`), and each such binding subscribes to it as to a signal.
  A component that reads no prop so, and a parent whose props read no signal, bundle none of the three.
- `__ac((run) => async (signal) => …) → AsyncComputed`: an async computed
  ([Async Computeds](../api-reference.md#async-computeds)). The argument makes the computed's function for a run,
  and compiled code writes that function with the run's two calls around each `await`:
  `run.a(await run.p(promise))`. `run.p(value)` ends the tracking of the stretch that is about to yield, and
  `run.a(value)` starts it again once the function resumes, or throws the run's abort when the run was overtaken;
  each returns what it is given, and each may be called twice in a row. The body is in
  `try { … } finally { run.p(); }`, and each `catch` of the function starts with `run.a();`. A function the build
  does not rewrite (one given by name, one that returns a promise without `async`) is passed as `() => fn`. An app
  without an async computed does not bundle it.
- `_l` on an async computed (`ASYNC_LOADED`): a property, not a helper. The runtime sets it to `2` before it
  writes the value of a run, and to `1` when a signal the run read changes: above `1` (`ASYNC_KEPT`), what loaded
  still answers what the computed asks. The compiled `when(user, ready, { loading, failed })` reads it, so that
  whether a value has loaded comes from the run, not from the value, and what loaded stays when reading the same
  thing again fails:
  - `loading`: `user.error() === undefined && user.loading() && !user._l`;
  - `ready`: `(user.error() === undefined || user._l > 1) && (!user.loading() || user._l)`;
  - `failed`: `user.error() !== undefined && !(user._l > 1)`.

  In a branch of a condition on the computed's own `loading()`, `ready` and `failed` leave the `_l > 1` part out.
  Each is an ordinary `__bindIf` over the computed's `error` and `loading` signals, with two anchors of its own.
- `__opt() → (computed, next) => void`: the optimistic values of one call of an action
  ([Actions](../api-reference.md#actions)). The compiled function of an action takes it before anything else of
  it runs, `const _o = __opt();` (`_o1`… where the file writes `_o`), and each `user.optimistic(next)` written in
  that function, at any depth, is `_o(user, next)`. `action()` sets the call that is starting around the start of
  its function, which is where `__opt()` finds it; the call ends its values when the function throws (they are
  removed) or returns (each computed reloads, and they are removed when its next value is written). Only a
  function with an `optimistic()` takes it: `action()` is the public function, and is not rewritten. An async
  computed has no `optimistic` member at run time. An app without an `optimistic()` does not bundle `__opt`.
- `_w` and `_o` on an async computed: properties, not helpers. The runtime writes each value a run loads through
  `computed._w(value)`, which is the value's signal until the computed is given its first optimistic value. From
  then on it is `__opt`'s: it keeps what loaded, and writes it to the signal with the optimistic values applied
  over it, in one write. `_o` is those values and what shows them, set by `__opt` alone.
- `thane dev` only, from `thane/runtime/hot`: `__hotSignal(signal, name, module?) → signal` registers a setup's
  (or, with `module`, a module's) signal with the page's hot state, and starts it from the value of the signal of
  that name it replaces. `__hotGlobalStyles(module, registerGlobalStyles, ...styles)` is what a module's
  `registerGlobalStyles(...styles)` is compiled into: under the development server the sheets are the module's, and
  a hot update that runs the module again replaces them; in any other page it calls the function it is given.

## Policy

Keep in `src/contracts/` only what binds the compiler to the runtime, or what both the compiler and the linter use. A constant nobody imports is deleted, not kept for later.

When a change touches compiler ↔ runtime coupling:

1. **A new helper** goes into `RUNTIME_HELPER`, is exported from `src/runtime/internal.ts` (`thane/runtime`), and is added to `internal-contract.test.ts`. One that only a development build calls goes into `HOT_RUNTIME_HELPER` and `src/runtime/hot-exports.ts` instead: a line added to a file that production bundles hold changes the names the bundler's minifier picks in every built app, even when the line itself is left out.
2. **The compiler emits it through `RUNTIME_HELPER`**, never as a string literal of its own, so that the import list and the conformance tests see it.
3. **A change to a helper's signature or to the markup of compiled templates** changes the compiled-output contract. Change the compiler and the runtime in the same commit, update this page, and add a "Breaking" line to the CHANGELOG: components compiled by an earlier version must be rebuilt.
4. **Run the checks** that cover the contract:
   ```bash
   bun run test
   bun run e2e:test
   bun run check:exports   # the package entries export exactly the documented names
   ```

If you add a new directive, binding kind, or internal helper:

1. Add the helper name to `RUNTIME_HELPER`, and the directive or function name to `FRAMEWORK_FN` if the compiler or linter must recognise it.
2. Update the compiler plugin that emits it.
3. Update the runtime function that handles it.
4. Add unit tests and E2E tests confirming the round-trip.

---

← [Back to Contributing](README.md)
