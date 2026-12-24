# Thane Beside React, Solid 2.0, ReactiveScript, Svelte and TSRX

What a component is written in, how much a browser downloads, and what tells you about a reactive mistake, and
when: Thane next to five other ways of writing a web UI.

Two kinds of statement are on this page, and they are kept apart:

- **What was measured here.** Every figure comes from this repository, with the command that gives it again.
- **What another project says of itself.** Each such statement is from that project's own documentation, linked
  under [Sources](#sources) with the day it was read. Those projects move: read their pages before you rely on a
  line here.

Where Thane has less than another, the page says so:
[What the Others Have That Thane Does Not](#what-the-others-have-that-thane-does-not).

The versions are React 19.3.1, Solid 2.0.5, ReactiveScript 0.3.1, Svelte 5.60.2 and Thane as this repository has
it. TSRX gives no version: it is described as its site and repository stood on 10 December 2026.

## At a Glance

|                                | React 19                                                       | Solid 2.0                                            | ReactiveScript                                             | Svelte 5                                                              | TSRX                                                          | Thane                                  |
| :----------------------------- | :------------------------------------------------------------- | :--------------------------------------------------- | :--------------------------------------------------------- | :-------------------------------------------------------------------- | :------------------------------------------------------------ | :------------------------------------- |
| A component is written in      | `.tsx`: TypeScript with JSX                                    | `.tsx`: TypeScript with JSX                          | `.rx`: a language of its own                               | `.svelte`: a file format of its own                                   | `.tsrx`: TypeScript with additions of its own                 | `.ts`: TypeScript                      |
| What runs in the browser       | React, which runs a component again and compares               | DOM code, and Solid's signals                        | Solid 2.0, under a runtime of its own                      | DOM code, and Svelte's runtime                                        | Its target: React, Preact, Solid, Vue, Hono, Ripple or Octane | DOM code, and the signals the app uses |
| State                          | Hooks                                                          | Signals                                              | Solid's signals, as the language's variables               | Runes: `$state`, `$derived`, `$effect`                                | Its target's                                                  | Signals                                |
| Data that is loaded            | `use()` under `<Suspense>` and an error boundary, or a library | An async memo under `<Loading>` and `<Errored>`      | `await` in a component, in `loading` and `errored` regions | `await` in a component under `<svelte:boundary>`, experimental        | Its target's, in `@try` blocks                                | `computed(async …)`, shown by `when()` |
| A reactive mistake is reported | By a linter                                                    | By a linter, or as it happens in a development build | By its compiler, as an error                               | By its compiler as a warning, or as it happens in a development build | By its target                                                 | By the build, as an error              |
| A counter, minified and gzip   | 66.0 KB                                                        | 11.4 KB                                              | 46.0 KB                                                    | 11.2 KB                                                               | Its target's                                                  | 0.9 KB                                 |

## Syntax

### A Counter

One button that counts its clicks. These are the files that [the size table](#size) is measured from, so each of
them builds.

React 19:

```tsx
import { useState } from 'react';

export default function App() {
  const [count, setCount] = useState(0);
  return <button onClick={() => setCount(count + 1)}>clicked {count}</button>;
}
```

Solid 2.0:

```tsx
import { createSignal } from 'solid-js';

export default function App() {
  const [count, setCount] = createSignal(0);
  return <button onClick={() => setCount((now) => now + 1)}>clicked {count()}</button>;
}
```

ReactiveScript:

```text
export default component App() {
  source count := 0
  <button onClick={() => { count := n => n + 1 }}>clicked {count}</button>
}
```

Svelte 5:

```svelte
<script>
  let count = $state(0);
</script>

<button onclick={() => count++}>clicked {count}</button>
```

Thane:

```ts
import { defineComponent, html, signal } from 'thane';

export const App = defineComponent(() => {
  const count = signal(0);
  return html`<button @click=${count(count() + 1)}>clicked ${count()}</button>`;
});
```

TSRX is not in the size table, so its example is its own, the conditional from its features page [TSRX-F]:

```text
function StatusBadge({ status }: { status: 'active' | 'idle' | 'offline' }) @{
  @if (status === 'active') {
    <span class="badge active">Online</span>
  } @else if (status === 'idle') {
    <span class="badge idle">Away</span>
  } @else {
    <span class="badge">Offline</span>
  }
}
```

What the six ask of a toolchain, and of a reader:

- **React and Solid 2.0** are TypeScript with JSX, a grammar of its own that TypeScript has built in. The two look
  alike and mean different things: React's function runs again on every change, and Solid's runs once.
- **ReactiveScript** is a new language: `source` declares state, `:=` writes it, and the markup is the last
  statement of the component. It has its own compiler and checker, and a guide of about 11,900 words in its
  package.
- **Svelte** is a file format: a script, markup and styles in one `.svelte` file, with runes (`$state`) that its
  compiler gives their meaning.
- **TSRX** adds to TypeScript: a component's body opens with `@{`, and `@if`, `@for` and `@try` are statements
  that hold markup. Its site calls it "a spiritual successor to JSX" [TSRX]. It comes with a language server, a
  TypeScript plugin, a Prettier plugin and an ESLint plugin of its own [TSRX-G].
- **Thane** is a `.ts` file, with no new grammar: TypeScript parses it as it stands. A template is a tagged
  template literal, and each `${…}` in it is a TypeScript expression, which `thane check` types for the place it
  is in. An editor that runs TypeScript 6 sees the same types with Thane's plugin.

What that costs Thane: the markup between the `${…}` is a string to TypeScript, so a mistake in it is reported by
Thane's compiler, not by TypeScript. And the grammar is TypeScript's while the meaning of a template is the
compiler's: `@click=${count(count() + 1)}` runs on the click, which the same expression in a plain template
literal would not.

### A Feed, Opened and Closed

The defect benchmark has a reference app for each of its three briefs in four frameworks, and each passes the same
50 hidden tests ([The Defect Benchmark](benchmarks/defects.md)). This is the same effect in each stock watcher: it
opens a live feed for the product that is watched, and closes it when that product changes, when the feed is
paused and when the panel goes.

React 19:

```tsx
const watched = watch === null || watch.paused ? null : watch.id;
useEffect(() => {
  if (watched === null) return;
  return watchStock(watched, (stock) =>
    setWatch((now) => (now !== null && now.id === watched ? { ...now, stock, updates: now.updates + 1 } : now)),
  );
}, [watched]);
```

Solid 2.0, in a panel component that is made anew for each product:

```tsx
createEffect(paused, (isPaused) => {
  if (isPaused) return;
  return watchStock(props.product.id, (figure) => {
    setStock(figure);
    setUpdates((count) => count + 1);
  });
});
```

ReactiveScript:

```text
watched = picked == null || paused ? null : picked.id

effect (watched) {
  if ($0 == null) return
  return watchStock($0, n => { figure := n; updates := u => u + 1 })
}
```

Thane:

```ts
effect(() => {
  const product = picked();
  if (product === undefined || paused()) return;
  const stop = watchStock(product.id, (figure) =>
    batch(() => {
      stock(figure);
      updates(updates() + 1);
    }),
  );
  onCleanup(stop);
});
```

Three of them return the cleanup from the effect, and Thane's is the longest. In Thane a cleanup is given to
`onCleanup()`, the one way to say it, and one that is returned is a build error
([THANE428](lint-rules.md#thane428)). React names what the effect depends on in a list, Solid 2.0 and
ReactiveScript in the effect's first part, and Thane follows what the function reads.

### A List That Is Loaded

The same app's list of products: it loads, it shows "loading products" during every load, and a failure shows its
message with a button that tries again.

React 19:

```tsx
const [attempt, setAttempt] = useState(0);
const [answer, setAnswer] = useState<Answer | null>(null);

useEffect(() => {
  let current = true;
  fetchProducts().then(
    (products) => {
      if (current) setAnswer({ of: attempt, products });
    },
    (thrown: Error) => {
      if (current) setAnswer({ of: attempt, message: thrown.message });
    },
  );
  return () => {
    current = false;
  };
}, [attempt]);

const list = answer?.of === attempt ? answer : null;

// and in the markup it returns:
<section data-testid="products">
  {list === null ? (
    <p>loading products</p>
  ) : 'message' in list ? (
    <p>
      products error: {list.message}{' '}
      <button data-testid="retry-products" onClick={() => setAttempt(attempt + 1)}>
        retry
      </button>
    </p>
  ) : (
    <ul>
      {list.products.map((product) => (
        <li key={product.id} data-testid="product" onClick={() => pick(product)}>
          {product.title}
        </li>
      ))}
    </ul>
  )}
</section>
```

Solid 2.0:

```tsx
const products = createMemo(() => fetchProducts());

// and in the markup it returns:
<section data-testid="products">
  <Loading on={isPending(() => products())} fallback={<p>loading products</p>}>
    <Errored
      fallback={(error, reset) => (
        <p>
          products error: {message(error())}{' '}
          <button data-testid="retry-products" onClick={reset}>
            retry
          </button>
        </p>
      )}
    >
      <ul>
        <For each={products()}>
          {(product) => (
            <li data-testid="product" onClick={() => setPicked(product)}>
              {product.title}
            </li>
          )}
        </For>
      </ul>
    </Errored>
  </Loading>
</section>
```

ReactiveScript:

```text
products = await fetchProducts()
source tries := 0

<section data-testid="products">
  {loading on(tries) fallback { <p>loading products</p> } {
    errored fallback(e) {
      <p>products error: {e.message}</p>
      <button data-testid="retry-products" onClick={() => { tries := n => n + 1; refresh products }}>retry</button>
    } {
      <ul>
        {for p in products {
          <li data-testid="product" onClick={() => { pick(p) }}>{p.title}</li>
        }}
      </ul>
    }
  }}
</section>
```

Thane:

```ts
const products = computed(async () => fetchProducts());
const failed = computed(() => products.error() !== undefined);
const rows = computed(() => (products.loading() || failed() ? [] : (products() ?? [])));

// and in the template it returns:
html`
  <section data-testid="products">
    ${when(products.loading(), html`<p>loading products</p>`)}
    ${when(
      failed(),
      html`<p>
        products error: ${products.error()?.message}
        <button data-testid="retry-products" @click=${products.reload()}>retry</button>
      </p>`,
    )}
    <ul>
      ${repeat(rows(), (product) => html`<li data-testid="product" @click=${pick(product)}>${product.title}</li>`, {
        key: 'id',
      })}
    </ul>
  </section>
`;
```

React's is the only one where the app itself drops an answer that arrives late (`current`) and says which try an
answer belongs to. The other three get that from an async value. The brief asks for the loading line on every
load, which is not what any of the three does by itself: Solid 2.0 and ReactiveScript say `on`, and Thane reads
`loading()` in a `when()` of its own. Where what loaded should stay on screen during a later load, Thane's shorter
form is `when(products, ready, { loading, failed })` ([Async Data](async.md#showing-it)).

The lines of each reference app, comments included:

| App       | React 19 | Solid 2.0 | ReactiveScript | Thane |
| :-------- | -------: | --------: | -------------: | ----: |
| catalogue |      125 |       103 |             86 |    97 |
| cart      |      173 |       136 |             92 |    63 |
| stock     |       89 |        79 |             59 |    77 |

Thane's author wrote all twelve, so read the table for its order of size and not for its last digit.

## Size

The JavaScript a browser downloads, from a minified production build:

```bash
bun bench/defects/harness/sizes.ts
```

**A counter**, the least each one ships:

|                  | React 19 | Solid 2.0 | ReactiveScript | Svelte 5 |  Thane |
| :--------------- | -------: | --------: | -------------: | -------: | -----: |
| Minified         | 213.3 KB |   28.0 KB |       125.4 KB |  28.1 KB | 1.7 KB |
| Minified, gzip   |  66.0 KB |   11.4 KB |        46.0 KB |  11.2 KB | 0.9 KB |
| Minified, Brotli |  56.7 KB |   10.5 KB |        41.5 KB |  10.1 KB | 0.8 KB |

**The reference apps** of the defect benchmark, minified and gzip. Each loads data, shows its failures and saves
or follows something:

| App       | React 19 | Solid 2.0 | ReactiveScript |  Thane |
| :-------- | -------: | --------: | -------------: | -----: |
| catalogue |  67.0 KB |   23.4 KB |        50.2 KB | 5.9 KB |
| cart      |  67.3 KB |   34.9 KB |        50.1 KB | 5.5 KB |
| stock     |  66.9 KB |   22.8 KB |        49.9 KB | 5.3 KB |

How they were built, and what is in them:

- React, Solid 2.0, ReactiveScript and Svelte are built by Vite 8.4.2 with its own minifier, and Thane by
  `thane build --prod`. Vite's module-preload polyfill, which is no part of a framework, is left out.
- A reference app's bundle holds the app, what it uses of its framework, and the client of the benchmark's fake
  backend, which is the same in every one: about 0.5 KB of each figure.
- React is used without a library. The benchmark's React arm may use TanStack Query, and the reference apps do
  not.

What the figures show:

- **React's size is its runtime's.** The counter and the three apps are within 1.3 KB of each other.
- **Solid 2.0 grows with what an app uses of it.** A counter is 11.4 KB. An app that loads data has the
  boundaries and the lanes that its async needs as well, and is twice that; the cart, with an optimistic store, is
  three times that. Solid's author gave 9.8 kB for a hello world in 2.0, up from 4.7 kB, and said "we can't tree
  shake it" [HN-RC].
- **ReactiveScript ships its runtime whole.** A compiled program is given the runtime as one object and calls its
  helpers as members of it, so a bundler keeps every helper, and everything of Solid that a helper uses, in every
  app. Its counter is four times Solid's. ReactiveScript is at 0.3 and was announced as an experiment: this is
  where it is, not where it has to stay.
- **Svelte 5's counter is the size of Solid 2.0's.** Svelte is not an arm of the benchmark, so there is no larger
  app of it here.
- **Thane ships what the app uses.** A counter is 0.9 KB, and each of the three apps, with its async computeds,
  its lists and conditionals and its own code, between 5 and 6 KB. What an app does not import is not in its
  bundle.
- **TSRX has no size of its own.** It compiles to another framework, with a runtime package of its own for each
  target (`@tsrx/react-runtime` and the like [TSRX-G]): what ships is the target and that. It was not measured
  here.

These are small apps. A framework's share of a bundle falls as the app's own code grows, and how much each one's
compiled components add as an app grows was not measured here.

## What Is Checked, and When

"If it builds, it updates" is Thane's claim: the build refuses the reactive mistakes it can read. The same five
mistakes in each:

| The mistake                                                        | React 19            | Solid 2.0               | ReactiveScript      | Svelte 5                | Thane                                            |
| :----------------------------------------------------------------- | :------------------ | :---------------------- | :------------------ | :---------------------- | :----------------------------------------------- |
| A value worked out once from state and shown: `double = count * 2` | Not a mistake there | A warning as it happens | Not a mistake there | A compiler warning      | Build error ([THANE417](lint-rules.md#thane417)) |
| State read after an `await` in a load                              | Not followed at all | A warning as it happens | Not a mistake there | A warning as it happens | Followed                                         |
| An older answer that arrives after a newer one                     | The app's to drop   | Dropped                 | Dropped             | Svelte's to order       | Dropped, and its request aborted                 |
| A load that fails, with nothing on the page to show it             | Nothing reports it  | An error as it happens  | Compile error       | No check is named       | Build error ([THANE420](lint-rules.md#thane420)) |
| A save that fails, with nothing to show it                         | Nothing reports it  | The promise rejects     | Compile error       | No check is named       | Build error ([THANE421](lint-rules.md#thane421)) |

"As it happens" is in a development build, when the code that holds the mistake runs. The rows, one by one:

- **A value worked out once.** React's component runs again, and ReactiveScript's `double = count * 2` is a
  derived value by the language. Solid 2.0 warns in a development build: "Top-level reactive read in component
  body" (`STRICT_READ_UNTRACKED`) [SOLID-CS]. Svelte's compiler warns, and builds: its message
  starts "This reference only captures the initial value" (`state_referenced_locally`) [SV-CW].
- **State read after an `await`.** A React effect follows nothing: what it depends on is a list, which a lint
  rule checks. In Solid 2.0 such a read is not followed. The rule is "Read every input before the first await",
  and a development build reports the read (`UNTRACKED_READ_AFTER_AWAIT`) [ASYNC] [RFC08]. In ReactiveScript a
  load is an equation, `products = await fetchProducts(category)` in the reference catalogue, which follows
  `category`. Svelte follows state that is read after the `await` in the expression itself, and warns as it
  happens when the `await` is inside a function the expression calls (`await_reactivity_loss`) [SV-RW]. Thane's
  compiler follows every read of a function written in the call, before and after each `await`; a function given
  by name is followed to its first `await`, and the build warns ([THANE429](lint-rules.md#thane429)).
- **An older answer.** In React the app drops it, as the list above does with `current`, or a library does. Solid
  2.0's async memo lets the overtaken run end and ignores what it gives [ASYNC]. Svelte orders its own updates,
  and says of two that overlap: "a fast update will be reflected in the UI while an earlier slow update is still
  ongoing" [SV-AWAIT]. Thane drops it, aborts the `AbortSignal` its function was given, and stops that run at its
  next `await`. A load written by hand, with a signal written in `.then()`, is a build error
  ([THANE423](lint-rules.md#thane423)).
- **A load that fails.** Solid 2.0 halts the reactive graph when a failure reaches no `<Errored>`
  (`REACTIVITY_HALTED`) [BOUND]. ReactiveScript refuses the program (`UNHANDLED_FAILURE`) [RXDIAG]. Svelte:
  "Errors in `await` expressions will bubble to the nearest error boundary" [SV-AWAIT]. Its pages name no check
  that there is one.
- **A save that fails.** In Solid 2.0 the promise an action returns rejects, and an action has no pending or
  error state of its own [MUT]. ReactiveScript refuses an action that does not catch its failures
  (`UNCAUGHT_ACTION_FAILURE`) [RXDIAG]. A Thane action never rejects: what it threw is in its `error()`, and the
  build refuses an action whose `error()` nothing reads.

TSRX is not in the table because these are rules about state, and TSRX takes its state from its target. What it
checks is its own syntax and the file's types: a language server, `tsrx-tsc` for a type check in CI, and compiler
errors with codes of its own [TSRX-G] [TSRX-F].

How much each one checks, in its own count: Solid 2.0 has about 75 diagnostic codes, raised in a development
build as the code runs [RFC08]. ReactiveScript has 65, all raised by its compiler, which is why it exists: the
same rules, before the code runs [RXDIAG]. Thane's are the lint rules THANE400 to THANE436 and the template
compiler's THANE006 to THANE018, all raised by the build, in `.ts` files ([Lint Rules](lint-rules.md)).

What Thane's build does not see is listed too: six mistakes that only a running app shows
([Reactivity Rules](reactivity-rules.md#what-only-a-running-app-shows)), and what builds and misbehaves today
([Known Limitations](known-limitations.md)).

## Async: Solid 2.0 and Thane, Rule by Rule

Thane's async design came after Solid 2.0's and took from it: async as a kind of derived value and not a separate
primitive, a fallback for the first load only, and an optimistic value that goes away by itself. Each row below is
something Solid 2.0's own documentation gives as a rule to remember or a diagnostic, and what Thane does there.

|                                 | Solid 2.0                                                                                                | Thane                                                                 |
| :------------------------------ | :------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------- |
| A signal read after `await`     | Not followed: "Read every input before the first await" [ASYNC]                                          | Followed                                                              |
| Cancelling an overtaken request | No `AbortSignal` is passed: an `AbortController` and `onCleanup`, before the first `await` [ASYNC]       | The function is given `signal`                                        |
| What an overtaken run does      | Runs to its end, and its result is ignored [ASYNC]                                                       | Stops at its next `await`                                             |
| A value that has not loaded     | Reading it throws `NotReadyError` to the nearest `<Loading>` [R-NRE]                                     | It is `undefined`, and its type says so                               |
| The first load and a later one  | Two mechanisms: `<Loading>` for the first, `isPending()` for later ones [R-PENDING]                      | One: `loading()`                                                      |
| A load asked for again by hand  | `refresh(x)` is silent unless `affects(x)` came first [R-REFRESH] [R-AFFECTS]                            | `x.reload()` sets `loading()`                                         |
| A read after a write            | The old value until the flush; `flush()` forces it; `batch` is gone [R-SIGNAL] [R-FLUSH]                 | The new value. `batch()` is there for when one notification is wanted |
| An effect                       | Two functions, one that reads and one that applies [R-EFFECT]                                            | One function                                                          |
| A save                          | A generator: `yield` waits, and a plain `await` "leaves the transaction" [R-ACTION] [MUT]                | A plain `async` function                                              |
| A write in an action            | Held until the action ends [R-ACTION]                                                                    | Applied when written                                                  |
| An optimistic value             | A second declaration beside the source (`createOptimistic`), and `refresh(source)` by hand [R-OPT] [MUT] | `x.optimistic(next)` on the value, and the reload is automatic        |
| A failed save                   | The returned promise rejects; no pending or error state of its own [MUT]                                 | `save.error()` and `save.pending()`; a call never rejects             |
| A failure nothing handles       | Halts the graph as it happens (`REACTIVITY_HALTED`) [BOUND]                                              | A build error                                                         |
| When async is not used          | In the bundle: "we can't tree shake it" [HN-RC]                                                          | Not in the bundle                                                     |

Two of these rows are what the defect benchmark met. With the smaller of its two models, four of five
ReactiveScript carts failed the same hidden test: the message of a failed refresh was still on the page while the
next refresh was out. A question that is asked again keeps its failure until the new answer, and a write that an
action makes is held until the action has finished
([What the Sessions Ran Into](benchmarks/defects.md#what-the-sessions-ran-into)).

**Svelte's async** is nearer Solid's than Thane's. "As of Svelte 5.36, you can use the `await` keyword inside your
components", behind an option: "This feature is currently experimental", and "The experimental flag will be
removed in Svelte 6" [SV-AWAIT]. State that an `await` depends on is held back with it: "changes to that state
will not be reflected in the UI until the asynchronous work has completed". A boundary's `pending` snippet shows
when the boundary is first created, "but not for subsequent updates, which are globally coordinated", and
`$effect.pending()` is how a later load is seen. There is no optimistic API on those pages. A `$derived` can be
written since 5.25, which "can be useful for things like _optimistic UI_" [SV-DERIVED]: the value goes back in a
`catch` the app writes.

**TSRX** has `@try` blocks with `pending` and `catch` parts over its target's own async: "Async work itself is
expressed using the target's own lazy-loading primitive" [TSRX-F].

## What the Others Have That Thane Does Not

- **React** has the ecosystem, and the experience of every model with it. In the defect benchmark a React session
  wrote about half the output of a Thane session and passed its first check more often
  ([What a Session Took](benchmarks/defects.md#what-a-session-took)). It renders on a server, and Thane does not.
- **Solid 2.0 holds the screen.** After the first load it keeps a whole frame on its old values until the new
  async value has arrived, so the screen "never mixes old and new" [ASYNC]. Thane does not hold: the region that
  is loaded keeps its last value and says `loading()`, and everything else updates at once. The rule for a screen
  that agrees with itself is the app's to follow: show a value that belongs with loaded data from the loaded data.
- **Solid 2.0 has one boundary for a subtree.** `<Loading>` catches every async read below it, in any component.
  In Thane each component shows its own async state, or its parent waits and passes loaded data down.
- **Solid 2.0 also has** `<Reveal>`, which orders several loading regions; stores and projections; context; an
  async iterable in a memo; and rendering on a server, with streaming, hydration and server functions. Thane has
  none of these: it renders nothing on a server (a build can write each page with its content, see
  [Prerendering](cli.md#prerendering)), and shared state is a module's signals.
- **ReactiveScript checks more.** Of 75 programs that its checker refuses, Thane's build refuses 40 and 16 are
  correct as Thane runs them; 3 build and misbehave, and 16 have nothing in Thane to be written with
  ([ReactiveScript's Rejected Programs, in Thane](benchmarks/reactivescript-scenarios.md)).
- **Svelte** has SvelteKit, with rendering on a server, and synchronized updates like Solid's holds.
- **TSRX** runs on seven frameworks, and brings its syntax to a team that keeps React.

## The Numbers

**ReactiveScript's rejected programs.** 75 programs about writes and async values that ReactiveScript's checker
refuses, each written in Thane and built
([the page](benchmarks/reactivescript-scenarios.md)):

| What Thane does with it | Programs |
| :---------------------- | -------: |
| The build refuses it    |       40 |
| Builds, and is correct  |       16 |
| Builds, and misbehaves  |        3 |
| No equivalent in Thane  |       16 |

**The defect benchmark, a pilot.** A coding agent builds the same three features in four frameworks, and hidden
tests count the reactive-state defects in what it built: 60 sessions on each of two models
([the page](benchmarks/defects.md)). Runs with no defect, of 15:

| Model            | React 19 | Solid 2.0 | ReactiveScript | Thane |
| :--------------- | -------: | --------: | -------------: | ----: |
| Large model      |       15 |        14 |             14 |    15 |
| Small model      |       15 |        14 |              9 |    15 |

What that shows is narrow, and the page says so at length. Both models are at the suite's ceiling in three of the
four frameworks, so the pilot does not rank React, Solid 2.0 and Thane. For Thane it shows this: an agent that
had never seen the framework, with a guide of 1,999 words and `thane check`, shipped no more defects in it than in
React. It took more work to get there: about twice the output tokens, and with the smaller model the first check
passed in 3 of 15 sessions. Thane's author wrote the tests.

A third set ran ReactiveScript and Thane alone, 15 sessions each, with a model of the size between
([A Third Set](benchmarks/defects.md#a-third-set-reactivescript-and-thane)): 10 and 12 runs with no defect, which
does not tell the two apart, and the Thane sessions took 57% of the output tokens and 56% of the time. The first
check passed in 2 of 15 sessions and in 8 of 15. The set also found two bugs in Thane, fixed since. Two more
sets ran Thane alone, before and after the function a `when()` takes was given the value in both of its forms
([Two More Sets](benchmarks/defects.md#two-more-sets-thane-alone)): 13 and 15 runs with no defect, and the first
check passed in 7 and in 11 sessions of 15.

The largest set is the latest: seven features in five frameworks, 105 sessions, with a newer version of the model of
the size between ([A Tenth Set](benchmarks/defects.md#a-tenth-set-five-frameworks-and-a-newer-model)). React, Solid
2.0, Thane and Angular 22 each finished 21 of 21 runs with no failed hidden test, and ReactiveScript 17. The suite is
too easy for that model to tell the four apart by their defects. They differ in what a session takes: 168,600 output
tokens for the 21 React sessions, 198,242 for Angular's, 206,870 for Solid 2.0's, 248,176 for Thane's and 326,700 for
ReactiveScript's.

**Size** is [above](#size).

**Not measured:** Svelte and TSRX are not arms of the defect benchmark, and this page compares no speed.

## Sources

Solid 2.0 and ReactiveScript were read on 19 November 2026, and Svelte and TSRX on 10 December 2026. The quotes
are theirs.

- [ASYNC] Solid: https://docs.solidjs.com/concepts/async-reactivity
- [BOUND] Solid: https://docs.solidjs.com/concepts/boundaries
- [MUT] Solid: https://docs.solidjs.com/concepts/mutations
- [RFC08] Solid's design records, `08-dev-diagnostics`: https://github.com/solidjs/solid/tree/main/documentation/solid-2.0
- [R-NRE], [R-PENDING], [R-REFRESH], [R-AFFECTS], [R-SIGNAL], [R-FLUSH], [R-EFFECT], [R-ACTION], [R-OPT] Solid's
  reference, the pages `not-ready-error`, `is-pending`, `refresh`, `affects`, `create-signal`, `flush`,
  `create-effect`, `action` and `create-optimistic` under https://docs.solidjs.com/reference/solid-js/
- [SOLID-CS] `CHEATSHEET.md` in the `solid-js` 2.0.5 package
- [HN-RC] Ryan Carniato, on Hacker News: https://news.ycombinator.com/item?id=49289585
- [RXDIAG] ReactiveScript's diagnostics: https://raw.githubusercontent.com/solidjs/reactivescript/main/guide/diagnostics.md
- [SV-AWAIT] Svelte: https://svelte.dev/docs/svelte/await-expressions
- [SV-DERIVED] Svelte: https://svelte.dev/docs/svelte/$derived
- [SV-CW] Svelte: https://svelte.dev/docs/svelte/compiler-warnings
- [SV-RW] Svelte: https://svelte.dev/docs/svelte/runtime-warnings
- [TSRX] https://tsrx.dev/
- [TSRX-G] https://tsrx.dev/getting-started and https://github.com/tsrx-org/tsrx
- [TSRX-F] https://tsrx.dev/features
- React: https://react.dev/reference/react/use and https://react.dev/reference/react/useOptimistic

← [Back to Docs](README.md)
