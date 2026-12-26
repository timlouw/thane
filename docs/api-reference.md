# API Reference

Complete API surface for the Thane framework, covering all public exports, the template markers, the router, and types.

## Package Exports

| Entry           | What it holds                                                                                              |
| :-------------- | :--------------------------------------------------------------------------------------------------------- |
| `thane`         | Signals, components, mounting, global styles, the template markers, and the types an app writes in its own code |
| `thane/router`  | `defineRoutes`, `navigate`, `navigateBack`, `href`, `currentPath`, `isActive`, `markActiveLinks`, `viewTransition`, `setMeta`, the search parsers, and the head-field helpers `metaName`, `metaProperty`, `linkTag` |
| `thane/client`  | Type declarations for `.css` imports, which `thane` includes (see below)                                   |
| `thane/runtime` | The helpers that compiled code calls. Only the compiler imports it: never import it in an app. It is not an API and changes with every version |
| `thane/runtime/hot` | The helpers that only a `thane dev` build's compiled code calls. No built app imports it |
| `thane/tsconfig.json` | The compiler options an app's `tsconfig.json` extends (`"extends": "thane/tsconfig.json"`) |

### `thane` (main entry)

#### Reactive Primitives

| Export     | Signature                                                                 | Description                                                                      |
| :--------- | :------------------------------------------------------------------------ | :------------------------------------------------------------------------------- |
| `signal`   | `<T>(initialValue: T) => Signal<T>`                                       | Create a reactive signal                                                         |
| `computed` | `<T>(derivation: () => T) => ReadonlySignal<T> & { dispose: () => void }` | Create a derived signal that auto-tracks dependencies; one created in a setup is disposed with its component |
| `computed` | `<T>(derivation: (signal: AbortSignal) => Promise<T>) => AsyncComputed<T>` | With an `async` function, a value that is loaded: [Async Computeds](#async-computeds) |
| `linked`   | `<T>(derivation: () => T) => Signal<T> & { dispose: () => void }`         | Create a signal that starts from a computation and can be written: it holds the function's value again when a signal the function read changes ([Linked Signals](signals.md#linked-signals)); one created in a setup is disposed with its component |
| `action`   | `<A extends unknown[]>(run: (...args: A) => Promise<unknown>) => Action<A>` | A change that is saved: an `async` function whose calls never reject, with `pending()` and `error()`: [Actions](#actions) |
| `effect`   | `(fn: () => void) => () => void`                                          | Create a side-effect that re-runs on dependency change, once for a batch, after the subscribers of the signal that changed. Returns dispose function; a run cleans up with `onCleanup()`, and what `fn` returns is not used (THANE428) |
| `onCleanup` | `(fn: () => void) => void`                                               | Run `fn` when what is running ends: the component whose setup or `onMount` calls it, when it is destroyed; the effect whose run calls it, before its next run |
| `batch`    | `(fn: () => void) => void`                                                | Batch multiple signal updates — each changed signal notifies once, after `fn`    |
| `untrack`  | `<T>(fn: () => T) => T`                                                   | Read signals without creating dependencies                                       |

#### Async Computeds

`computed()` with an `async` function is an async computed: a value that is loaded. [Async Data](async.md) shows
how it is used, and the rules it follows, each with an example that runs, are
[AS-1 to AS-8](reactivity-rules.md#async-computeds).

```typescript
const id = signal(1);

const user = computed(async (signal) => {
  const response = await fetch(`/api/users/${id()}`, { signal });
  if (!response.ok) throw new Error(response.statusText);
  return (await response.json()) as User;
});

user(); // User | undefined: the last value that loaded
user.loading(); // true while a run is in flight
user.error(); // what the latest run threw
user.reload(); // runs it again now
await user.load(); // the value, for other async code
```

| Member      | Type                      | Description                                                                                         |
| :---------- | :------------------------ | :-------------------------------------------------------------------------------------------------- |
| `user()`    | `T \| undefined`          | The last value that loaded, and `undefined` until the first run has ended. It is kept while a later run is in flight and when one fails |
| `loading`   | `ReadonlySignal<boolean>` | `true` from the start of a run to its end: the first load, and each one after it                    |
| `error`     | `ReadonlySignal<Error \| undefined>` | What the latest run threw, as an `Error`, and `undefined` when it threw nothing. A new run clears it |
| `reload`    | `() => void`              | Runs the function again now. A run in flight is overtaken                                            |
| `load`      | `() => Promise<T>`        | A promise of the value: it waits for the run in flight, and rejects with what that run threw. One async computed reads another with `await user.load()`, and runs again when `user` does |
| `optimistic` | `(next: T \| ((current: T) => T), options?: { key: string \| number }) => void` | In the function of an action, shows a value over the loaded one until the action has saved it; with a `key`, in the place of the value shown for that key: [Actions](#actions) |
| `subscribe` | as a signal's             | Called with each value that loads                                                                   |
| `dispose`   | `() => void`              | Stops it: the run in flight is aborted, and nothing starts another                                  |

- **When it runs.** The first read starts it, whether of the value, of `loading()` or `error()`, or a call of
  `load()`. It runs again when a signal its function read has changed: once for the changes that are made
  together, while a binding, an effect or another computed follows it, and at its next read otherwise.
- **What it follows.** Every signal the function reads, before and after each `await`: the build compiles the
  function so that a run goes on following when it resumes. A read in a function it calls is followed up to that
  function's first `await`.
- **The newest run wins.** A run that is overtaken (a signal it read changed, or `reload()` was called) has its
  `signal` aborted, and stops at its next `await` with an `AbortError`, the error an aborted `fetch` throws. A
  `catch` in the function is not given that error, and a `finally` runs. What the run would have returned is
  dropped.
- **A failure** is the value of `error()`, and the rejection of `load()`. It is an `Error`: one that the run
  threw is given as it is, and anything else that was thrown is the `message` of a new one and its `cause`. So an
  `error()` that is not `undefined` is a run that failed, and a template shows `user.error()?.message`, with no
  check of what was thrown. A failure that no binding,
  effect or computed follows through `error()`, and no `load()` waits for, is reported as an uncaught error, so
  that none is lost: the failure of a computed that something follows, by its value or its `loading()`. One that
  nothing follows at all, of a page that was left while it loaded or of a cache's entry that is not on screen, is
  not reported: it stays in `error()` for what reads it next. A branch that the end of loading puts on the page follows it in time: `when(user.loading(),
  …, …)` may show `user.error()` in its second template.
- **In a template** it is shown by its state: `when(user, ready, { loading, failed })` is given the computed
  itself, and shows `ready` once a value has loaded, whatever the value is and through every reload, `loading`
  until then, and `failed` while the latest run has failed and nothing that loaded answers what it asked. A
  reload that fails leaves `ready` on screen, and `error()` says so
  ([An Async Computed](directives/when.md#an-async-computed)). A function as `ready`, `(u) => …`, receives what
  it loaded: `u` is a `T`, without the `undefined`. An async computed that a template shows has its failure shown too, by a `failed`
  template or by a read of its `error()`, and by that read where it is loaded again (`reload()`, or an action's
  `optimistic()`): the build refuses one that is not ([THANE420](lint-rules.md#thane420)), unless its function
  catches its own failures and gives them as a part of its value.
- **Ownership.** As a computed: one created in a component's setup is disposed with the component, which aborts
  its run and so cancels a request that was given `signal`. It cannot be written
  ([THANE419](lint-rules.md#thane419)), and its function writes no signal
  ([THANE418](lint-rules.md#thane418)).

**The function is written in the call.** The build compiles `computed(async (signal) => …)` where it stands, in
any file of the build, a store module among them. What that leaves out:

- A function given by name, `computed(loadUser)`, is an async computed that is followed up to its first `await`
  only. The build warns ([THANE429](lint-rules.md#thane429)).
- A function without `async` that returns a promise, `computed(() => api.user(id()))`, is an async computed by its
  type. With a type the build cannot read (`any`), it is compiled as a plain computed, and a development build
  throws when it gives a promise: `[thane] A promise is what the computed … returned, and the build did not compile
  it into an async computed.`
- An `await` in a function written inside the async computed's function (`ids.map(async (id) => …)`) is that
  function's own: what it reads after it is not followed, and an overtaken run does not stop there.
- `for await`, a generator and `await using` are build errors ([THANE426](lint-rules.md#thane426)). Values that
  keep arriving are a signal's, written by a connection that an effect opens.

#### Actions

`action()` is given an `async` function that changes something and saves it. [Async Data](async.md#saving-a-change)
shows how it is used, and the rules it follows, each with an example that runs, are
[AC-1 to AC-7](reactivity-rules.md#actions).

```typescript
const user = computed(async (signal) => api.user(id(), signal));

const rename = action(async (name: string) => {
  user.optimistic((current) => ({ ...current, name })); // on screen now
  await api.rename(id(), name); // throws: the name is the loaded one again, and rename.error() is set
}); // returns: user reloads, and the optimistic name stays until what it loaded is in

rename('Ada'); // a call never rejects
rename.pending(); // true while a call is in flight
rename.error(); // what a call threw, until the next call starts
if (await rename('Ada')) navigate('/users'); // true when the function finished
```

| Member      | Type                               | Description                                                                                |
| :---------- | :--------------------------------- | :----------------------------------------------------------------------------------------- |
| `rename(…)` | `(...args: A) => Promise<boolean>` | Runs the function with these arguments. The promise never rejects: it is `true` when the function finished, and `false` when it threw |
| `pending`   | `ReadonlySignal<boolean>`          | `true` from the start of a call until every call in flight has ended                       |
| `error`     | `ReadonlySignal<Error \| undefined>` | What a call threw, as an `Error`, and `undefined` when none has. A new call clears it; a call that ends well leaves what another one threw |

The word is `pending()` on an action and `loading()` on a value that is read: a save is not a load.

- **A call** runs the function as it is written: an action is a plain `async` function, and `await` is `await`.
  Calls may overlap, and each runs on its own. What the function reads is not followed: an effect that calls an
  action does not run again for a signal the action read.
- **A failure** is the value of `error()`, and the `false` of the call's promise. It is an `Error`, as an async
  computed's is: what the function threw, or a new one whose `message` and `cause` are what it threw. A template
  shows `rename.error()?.message`. What the
  function wrote to signals before it threw stays written: only its optimistic values are taken away. A failure
  goes nowhere else, so the build refuses an action whose `error()` nothing reads
  ([THANE421](lint-rules.md#thane421)), unless its function catches its own failures: every `await` in a `try`
  whose `catch` throws nothing, or tells the failure elsewhere before it throws it on.
- **In a template** an action is called on an event, and its state is read as any signal is:
  `<button @click=${rename(draft())} disabled=${rename.pending()}>`, and
  `` when(rename.error(), html`<p>Not saved</p>`) ``.
- **`user.optimistic(next)`** in the function shows a value over the async computed `user` at once: the value the
  save is expected to give, shown before the server has answered. `next` is the value, or a function of the
  current value. It is not for data that is still loading, which is the `loading` option of `when()`. A value
  worked out from `user()` itself is the one on screen as the action started, and would cover a newer one that
  loads while the save waits: the build refuses it, and asks for the function ([THANE430](lint-rules.md#thane430)).
  - When the function **throws**, the value is removed, and `user()` is what it loaded again. There is no rollback
    to write.
  - When it **returns**, `user` reloads, and the value stays until what that gives is in: the screen goes from the
    optimistic value to the loaded one with no other value between them. When that reload fails, `user()` stays the
    optimistic value until a later run has loaded a value, and `user.error()` is what the reload threw.
  - **Several values** over one computed are kept in the order they were made, each applied over the latest loaded
    value. Two actions in flight on one list both show, and when one has ended the other's is applied again over
    the new list. One that is made before the first value has loaded shows when that value is in.
  - **A value for one item** is given with the item's key: `cart.optimistic(next, { key: id })`. It takes the place
    of the value that is shown for that key, whichever call gave it. Two saves of one line in flight then show the
    later choice in whatever order they end, where two values without a key show the earlier choice again once
    the later save has ended first. When the later save throws while the earlier one is still in flight, the
    earlier choice shows again. A key is text or a number, and a value without one is never replaced.
  - While it is there, the value is what `user()` gives: to a binding, a `when(user, …)`, a computed and an effect.
    `await user.load()` gives what was loaded, without it.
  - A computed that was given no optimistic value is reloaded by hand: `other.reload()` in the function.
- **Where `optimistic()` is written.** In the function given to `action()`, or in a function written inside that
  one: the build ties each `optimistic()` to the call of the action it is written in, so a value is known for its
  call after any `await`. Anywhere else it is a build error ([THANE425](lint-rules.md#thane425)): in a handler, in
  a function the action calls, and in a function that `action()` is given by name. One that runs after its action
  has ended, in a timer the function did not wait for, shows nothing, and a development build throws:
  `` [thane] `optimistic()` ran after its action had ended, so its value is not shown. ``
- **`for await`** is allowed in an action: a reply that arrives piece by piece is an action that writes a signal on
  each turn of the loop.

  ```typescript
  const reply = signal('');
  export const ask = action(async (question: string) => {
    reply('');
    for await (const piece of api.answer(question)) reply(reply() + piece);
  });
  ```

#### Component API

| Export                 | Signature                                                          | Description                               |
| :--------------------- | :----------------------------------------------------------------- | :---------------------------------------- |
| `defineComponent`      | `<P>(setup: (ctx: ComponentContext<P>) => ComponentReturnType \| Fragment) => Component<P>` | Define a component: its setup returns its object, or its template alone |
| `definePage`           | `(pattern, setup: (ctx: PageContext<typeof pattern>) => ComponentReturnType \| Fragment) => Page<typeof pattern>` | Define a route's page: `pattern` is the route's, and types `route.params` ([Pages](routing.md#pages)) |
| `definePage`           | `(pattern, load: (route, signal: AbortSignal) => Data \| Promise<Data>, setup: (ctx: LoadedPageContext<typeof pattern, Data>) => …) => Page<typeof pattern>` | A page that loads its data before it shows, and reads it as `data` ([Loading a Page's Data](routing.md#loading-a-pages-data)) |
| `mount`                | `(component, options?: { target?, props? }) => MountHandle`, `(shell, options: MountOptions & { routes }) => MountHandle`, `(routes, options?: { target?, scrollRestoration?, transition? }) => MountHandle` | Mount a component, a shell with the routes, or the routes alone. `scrollRestoration` and `transition` without routes are a type error |
| `unmount`              | `(handle: MountHandle) => void`                                    | Destroy a mounted component               |
| `registerGlobalStyles` | `(...styles: string[]) => void`                                    | Register global styles (deduplicated)     |
| `ref`                  | `<T extends Element = HTMLElement>() => Ref<T>`                    | A ref to an element of the template, put in its tag: `<input ${input}>`; `input.el` is the element from `onMount` on ([Element Refs](templates.md#element-refs)) |

`ComponentReturnType` and `MountOptions` are described under [Shapes You Pass In](#shapes-you-pass-in).

#### Template Markers

`import { html, css, when, repeat } from 'thane'`. The compiler turns each use into DOM code at build time, so none of them reaches the bundle. It finds them by name: import them under their own names (THANE413). Called at run time, outside a compiled template, each one throws.

| Export     | Signature                                                                                                                                                                         | Description                                  |
| :--------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------- |
| `html`     | `(strings: TemplateStringsArray, ...values: any[]) => Fragment`                                                                                                                   | Tagged template for HTML content             |
| `css`      | `(strings: TemplateStringsArray, ...values: any[]) => string`                                                                                                                     | Tagged template for CSS content              |
| `when`     | `<T>(value: T, then: Fragment \| ((value: Truthy<T>) => Fragment), otherwise?: Fragment) => Fragment`                                                                             | Show `then` while the value is truthy, `otherwise` (or nothing) while it is not |
| `when`     | `<T>(value: AsyncComputed<T>, ready: Fragment \| ((value: T) => Fragment), states?: { loading?: Fragment; failed?: Fragment }) => Fragment`                        | Show an async computed by its state: `ready` once a value has loaded, `loading` until then, `failed` while the latest run has failed with nothing loaded for what it asked |
| `repeat`   | `<T>(items: readonly T[], row: (item: T, index: number) => Fragment, options?: { key?: keyof T \| ((item: T, index: number) => string \| number); empty?: Fragment }) => Fragment` | List rendering with keyed reconciliation     |

A condition is not a value that is always a function: pass a signal's value, `when(open(), …)`, not the signal. A value that
may be missing is a condition, a `Signal | undefined` among them, and the narrowed branch reads it. The one signal `when()` is given itself is an async computed ([An Async Computed](directives/when.md#an-async-computed)): its options are written in the call, and in a function as `ready` the computed's value is typed without `undefined`. `repeat()`'s row and options are written in the call (THANE010): the row is an arrow function of the item and its index, plain names both, that returns its template. The key is the name of a property whose values are strings or numbers, or a function of the item. A directive's templates may also be plain template literals of markup; a component's `template` is an `html` template.

### `thane/router` (subpath export)

| Export         | Signature                                               | Description                                                              |
| :------------- | :------------------------------------------------------ | :----------------------------------------------------------------------- |
| `defineRoutes` | `(routes: { [path: '/…']: Route; notFound: Route; error?: Route; loading?: { component: Page; delay?: number } \| { color?: string; height?: string; label?: string; delay?: number } \| false }, options?: RouterOptions) => typeof routes` | Define the route map with type-safe keys, which `mount()` takes. `loading` is what shows [while a page is on its way](routing.md#while-a-page-is-on-its-way). `options` gives the site's head and the app's own head fields ([Route Heads](routing.md#route-heads)) |
| `navigate`     | `(path: RoutePaths) => void`, `(pattern, params) => void` | Navigate to a path, or to a route pattern with its parameters filled in |
| `href`         | `(pattern, params) => RoutePaths`                       | A route pattern's path with its parameters filled in, URL-encoded: `href('/users/:id', { id: 7 })` is `/users/7`; the route's search values go into the query |
| `searchString`, `searchNumber`, `searchFlag`, `searchOneOf` | `(…) => SearchParser<T>` | Parsers for a route's `search` schema ([Search Parameters](routing.md#search-parameters)) |
| `navigateBack` | `() => void`                                            | Navigate back in browser history                                         |
| `currentPath`  | `ReadonlySignal<string>`                                | The current pathname, as a signal                                        |
| `markActiveLinks` | `() => void`                                         | From now on, each time a route is on screen, the links to the current path get `aria-current="page"` |
| `isActive`     | `(pattern) => boolean`                                  | Whether the current path is a route's (`'/users/:id'`), or below one (`'/work/*'`); a template that calls it follows the path |
| `viewTransition` | `RouteTransition`                                     | What `mount()`'s `transition` option takes: each change of page is a view transition of the browser's ([Route Transitions](routing.md#route-transitions)) |
| `setMeta`      | `(meta: AppRouteMeta) => void`                          | Set head fields of the page on screen, until the next route loads         |
| `metaName`     | `(name: string) => CustomMetaField<string>`             | A custom head field for `<meta name="…">`                                |
| `metaProperty` | `(property: string) => CustomMetaField<string>`         | A custom head field for `<meta property="…">`                            |
| `linkTag`      | `(rel: string, attributes?: Record<string, string>) => CustomMetaField<string>` | A custom head field for `<link rel="…" href="…">`       |

Its types: `RouteMeta` (the built-in head fields), `SiteMeta` (those and `siteUrl`, `titleTemplate`, `trailingSlash`), `RouteImage`,
`HeadTag`, `CustomMetaField`, `AppRouteMeta` (the built-in fields and the app's own, as `setMeta()` takes them),
`SearchParser<T>` (a query parameter's parser: the raw value, `undefined` when the URL has none, to the value a
page reads) and `SearchSchema` (a route's `search`: each parameter's name with its parser).

### `thane/runtime`

The entry that compiled code imports its helpers from (`__registerComponent`, `__bindIf`, `__list` and the others). An app never imports it, and nothing in it is covered by the version's API: helpers change whenever the compiler's output does.

---

## Types

`thane` exports these types for an app to write in its own code:

| Type                       | Use it for                                                                                  |
| :------------------------- | :------------------------------------------------------------------------------------------ |
| `Signal<T>`                | A read/write signal: component fields, signal props, service state                          |
| `ReadonlySignal<T>`        | A signal that others may only read, such as state a service owns and exposes; a `computed()` is one, and is not a `Signal<T>` |
| `AsyncComputed<T>`         | What `computed()` returns for an `async` function: a prop or a parameter that receives one ([Async Computeds](#async-computeds)) |
| `Action<A>`                | What `action()` returns, `A` being its arguments as a tuple: a prop or a parameter that receives one ([Actions](#actions)) |
| `ComponentContext<P>`      | The setup function's parameter, for example in a helper shared by several setup functions  |
| `PageContext<Pattern>`     | A page's: `PageContext<'/users/:id'>['route']` is the type of that page's `route`          |
| `LoadedPageContext<Pattern, Data>` | That of a page that loads its data: a page's, and `data`                           |
| `Component<P>`             | What `defineComponent()` returns: a parameter that receives a component to `mount()`        |
| `Fragment`                 | An `html` template as a value: a fragment a module exports, a prop that holds one (a slot)  |
| `Ref<T>`                   | What `ref<T>()` gives: `el`, the element of the tag that holds it                              |
| `MountHandle`              | The result of `mount()`, kept to destroy the component later                                |
| `RoutePaths`               | A variable or prop that holds a navigation target                                           |

```typescript
import type {
  Signal,
  ReadonlySignal,
  AsyncComputed,
  Action,
  ComponentContext,
  LoadedPageContext,
  PageContext,
  Component,
  Fragment,
  MountHandle,
  Ref,
  RoutePaths,
} from 'thane';
```

### Core Types

```typescript
type ReadonlySignal<T> = {
  (): T; // Read only
  subscribe: (callback: (value: T) => void, skipInitial?: boolean) => () => void;
};

type Signal<T> = ReadonlySignal<T> & {
  (newValue: T): T; // Write
  readonly [writable]: true; // A brand a ReadonlySignal lacks: a computed() is not a Signal
};

type AsyncComputed<T> = ReadonlySignal<T | undefined> & {
  loading: ReadonlySignal<boolean>; // A run is in flight
  error: ReadonlySignal<Error | undefined>; // What the latest run threw
  reload: () => void; // Run again now
  load: () => Promise<T>; // The value, once the run in flight has ended
  optimistic(next: T | ((current: T) => T), options?: { key: string | number }): void; // In an action: a value over the loaded one
  dispose: () => void;
};

type Action<A extends unknown[] = []> = {
  (...args: A): Promise<boolean>; // Never rejects: true when the function finished
  pending: ReadonlySignal<boolean>; // A call is in flight
  error: ReadonlySignal<Error | undefined>; // What a call threw, until the next call starts
};
```

### Component Types

```typescript
interface ComponentContext<P = {}> {
  root: HTMLElement; // Host DOM element
  props: Readonly<P>; // Component props
}

// What the setup of definePage('/users/:id', …) receives
interface PageContext<Pattern extends string = string> {
  root: HTMLElement; // Host DOM element
  route: RouteContext<Pattern>; // The route the page is shown for (Route Context, below)
}

// What the setup of definePage('/users/:id', load, …) receives
interface LoadedPageContext<Pattern extends string, Data> extends PageContext<Pattern> {
  data: NonNullable<Data>; // What the load returned
}

// Calling a component in a template gives a Fragment
// Called without props when they are all optional: Nav()
type Component<P> = {} extends P ? (props?: P) => Fragment : (props: P) => Fragment;

// An html template, a child component call or a directive. It has nothing to read or call: its one member is a
// brand of the type, so that an object written by hand is not taken for one
interface Fragment {
  readonly [fragmentBrand]: true;
}

interface MountHandle {
  root: HTMLElement; // Host element
  destroy: () => void; // Teardown
}
```

### `RoutePaths`

The paths `navigate()` accepts. Before Thane has generated the route types (`thane dev`, `build`, `serve`, `check` and `types` do), it is `string`. After that it is the union of the app's route patterns, with each `:param` segment written as `${string}`, and each of those paths with a query or a hash after it:

```typescript
// Routes '/', '/about' and '/users/:id'
type Path = '/' | '/about' | `/users/${string}`;
type RoutePaths = Path | `${Path}?${string}` | `${Path}#${string}`; // '/about?tab=team', '/users/7#posts'
```

---

## Shapes You Pass In

The objects below are typed where you write them — TypeScript infers them, and editors show them in hovers under these names — but they are not exported. An app does not need to import them.

### Setup Return Object (`ComponentReturnType`)

```typescript
type ComponentReturnType = {
  template?: Fragment; // html`` template
  styles?: string; // css`` template or an imported .css file
  onMount?: () => void;
  onDestroy?: () => void;
};
```

A setup function returns one such object, or its template alone (THANE412).

### Mount Options (`MountOptions`)

```typescript
// mount(App, options), mount(Shell, { routes, … }), mount(Routes, { target, scrollRestoration })
interface MountOptions {
  target?: HTMLElement; // Default: document.body
  props?: Record<string, any>; // The component's props
  routes?: RoutesConfig; // From defineRoutes(): the component is the shell, pages go into its <router-outlet>
  scrollRestoration?: boolean | ScrollRestorationConfig; // Only with routes (a type error without). Default: enabled
  transition?: RouteTransition; // Only with routes: viewTransition, from thane/router. Default: the pages are swapped at once
}
```

### Router Options

```typescript
// A route that shows a page
interface PageRoute {
  component: Component<any> | Page | (() => Promise<Component<any> | Page>); // Given, or loaded: () => import('./home.js').then((m) => m.HomePage)
  meta?: RouteMeta | ((route: UntypedRouteContext) => RouteMeta); // The document head (routing.md, Route Heads)
  canEnter?: (route: UntypedRouteContext) => boolean | RoutePaths | Promise<boolean | RoutePaths>; // routing.md, Redirects and Guards
  search?: SearchSchema; // The query parameters the page reads, each with its parser (routing.md, Search Parameters)
}

// A route that sends its path elsewhere
interface RedirectRoute {
  redirectTo: RoutePaths | ((route: UntypedRouteContext) => RoutePaths);
}

type Route = PageRoute | RedirectRoute;

interface RouterOptions {
  meta?: SiteMeta; // siteUrl, titleTemplate, trailingSlash, and the default of every head field
  customMeta?: Record<string, CustomMetaField>; // The app's own head fields
}

interface ScrollRestorationConfig {
  behavior?: ScrollBehavior; // 'auto' | 'instant' | 'smooth'. Default: 'auto'
  left?: number; // Reset left offset
  top?: number; // Reset top offset
  resetOnNavigate?: boolean; // Default: true
  restoreOnBackForward?: boolean; // Default: true
}
```

### Route Context

What a page reads as `route`. Its `pattern` and `params` are typed from the pattern `definePage()` is given: for
`'/users/:id'`, `params` is `{ readonly id: string }`. `path` is the path as the address has it, a `string`
(`/about/` when the page was reached with the slash). `search` is typed from the route's `search` schema, and
`error` is there on the page of the `error` route only. A guard, a redirect
function and a `meta` function of the route table receive this untyped form:

```typescript
interface UntypedRouteContext {
  readonly path: string;
  readonly pattern: string;
  readonly params: Record<string, string>;
  readonly searchParams: URLSearchParams;
  readonly search: Record<string, unknown>; // The route's search values, parsed (typed from its schema)
  readonly hash: string;
  readonly title: string;
  readonly state: unknown;
  readonly error?: unknown; // On the error route: what failed
}
```

---

## CSS Module Declaration

`thane` includes the type declarations for CSS file imports, from its `client.d.ts`:

```typescript
// client.d.ts
declare module '*.css' {
  const css: string;
  export default css;
}
```

A project needs no `tsconfig.json` entry for them. The `thane/client` subpath is the same file: a project that lists
`"types": ["thane/client"]` keeps working, with the declaration once.

← [Back to Docs](README.md)
