# Thane Developer Documentation

Thane is a **compile-time component framework** for TypeScript. Templates are compiled to optimized vanilla JavaScript at build time — static template cloning, direct DOM navigation, and fine-grained signal subscriptions — so the browser does the absolute minimum work at runtime.

**About 1 KB gzipped for a counter app** · Zero virtual DOM · TypeScript-first · Lint rules and build errors for silent failures

---

## Getting Started

Create a project with `thane init`, add components with `thane generate component`, and run the dev server.

```typescript
import { defineComponent, signal, mount, html } from 'thane';

export const Counter = defineComponent(() => {
  const count = signal(0);
  return html`<button @click=${count(count() + 1)}>Clicks: ${count()}</button>`;
});

mount(Counter);
```

**→ [Getting Started](getting-started.md)**

---

## Thane for Agents

For the people who put an AI coding agent to work on a Thane app: the guide the agent reads (`AGENTS.md`), what
the build guarantees, how the agent checks its work with `thane check`, and what it brings from React.

**→ [Thane for Agents](thane-for-agents.md)**

---

## Signals

Reactive primitives — `signal()`, `computed()`, `linked()`, `effect()`, `batch()`, `untrack()`, `onCleanup()`.

```typescript
const name = signal('world');
const greeting = computed(() => `Hello, ${name()}!`);
effect(() => console.log(greeting())); // logs: "Hello, world!"
name('Thane');                          // logs: "Hello, Thane!"
```

**→ [Signals](signals.md)**

---

## Async Data

Values that are loaded and changes that are saved — `computed(async …)` with `loading()`, `error()` and
`reload()`, `when()` over its states, `action()` with `pending()` and `error()`, optimistic values, and data that
keeps arriving.

```typescript
export const user = computed(async (signal) => api.user(id(), signal)); // the newest run wins
export const rename = action(async (name: string) => api.rename(id(), name)); // a call never rejects
```

**→ [Async Data](async.md)**

---

## Components

Define components with `defineComponent()`, receive typed props, pass templates as slots, use lifecycle hooks and
`onCleanup()`, and mount to the DOM.

```typescript
export const Greeter = defineComponent<{ name: string }>(({ props }) => ({
  template: html`<h1>Hello, ${props.name}!</h1>`,
  onMount: () => console.log('Mounted'),
  onDestroy: () => console.log('Destroyed'),
}));
```

**→ [Components](components.md)**

---

## Templates

Tagged template literals — `html` templates, text, attribute and style bindings, `class:` toggles, `bind:value`,
element refs, and fragments.

```typescript
template: html`
  <span style=${'color:' + color()}>
    ${label()}: ${count()}
  </span>
`
```

**→ [Templates](templates.md)**

---

## Event Handling

Bind DOM events with `@event` syntax: each handler's event is typed for its element, and modifiers handle the
usual chores.

```typescript
html`<form @submit.prevent=${save}><input @keydown.esc=${(e) => e.currentTarget.blur()} /></form>`
```

**→ [Event Handling](event-handling.md)**

---

## Directives

Conditional rendering and list rendering — `when()`, with an else branch, a narrowing form and the states of an async computed (`loading`, what it loaded, `failed`), and `repeat()`.

```typescript
template: html`
  ${when(isVisible(), html`<div>Shown conditionally</div>`)}
  ${repeat(items(), (item) => html`<li>${item.name}</li>`, { key: 'id', empty: html`<li>No items</li>` })}
`
```

**→ [Directives Overview](directives/README.md)** · [when](directives/when.md) · [repeat](directives/repeat.md)

---

## Routing

Type-safe client-side routing with `defineRoutes()`: a `<router-outlet>`, plain `<a href>` links, lazy pages,
typed parameters and search values, guards, heads, active links and scroll restoration.

```typescript
const Routes = defineRoutes({
  '/':          { component: () => import('./pages/home.js').then((m) => m.HomePage), meta: { title: 'Home' } },
  '/users/:id': { component: () => import('./pages/user.js').then((m) => m.UserPage), meta: { title: 'User' } },
  notFound:     { component: () => import('./pages/404.js').then((m) => m.NotFound), meta: { title: '404' } },
});
```

**→ [Routing](routing.md)**

---

## Styling

Scoped CSS (each selector prefixed with the component's class), global styles, and CSS file imports.

```typescript
return {
  template: html`<div class="card">...</div>`,
  styles: css`.card { padding: 1rem; & h1 { color: blue; } }`,
};
```

**→ [Styling](styling.md)**

---

## State Management

Patterns for shared state — module-level signals, nested signals for lists, a list loaded from an API, computed aggregations, localStorage persistence.

```typescript
// state/global.ts
export const count = signal(0);
export const doubled = computed(() => count() * 2);
```

**→ [State Management](state-management.md)**

---

## CLI

`thane init`, `thane generate component`, `thane dev` with hot updates, `thane build`, `thane serve`, `thane check`,
`thane types` — plus configuration file support. `--prerender` writes each page of a production build with the
content the app shows on it.

```bash
thane dev --port 3000 --open
thane build --prod --gzip --analyze
thane build --prod --prerender
```

**→ [CLI Reference](cli.md)**

---

## Compiler

How the build pipeline works — the bundler's plugins, template compilation, binding generation, and optimizations.

**→ [Compiler](compiler.md)**

---

## Reactivity Rules

What an app has to get right for the page to follow its state, as numbered rules: signals, bindings, props,
conditionals, lists, data that is loaded and changes that are saved. Each rule has an example that builds and one
the build refuses, with what the build prints, and every example is run by the test suite.

```typescript
const double = count() * 2;               // read once in the setup: `${double}` is a build error (SG-2)
const live = computed(() => count() * 2); // follows count
```

**→ [Reactivity Rules](reactivity-rules.md)**

---

## How Thane Compares

Thane beside React 19, Solid 2.0, ReactiveScript, Svelte 5 and TSRX: what a component is written in, the same
code in each, how much a browser downloads, which reactive mistakes each one reports and when, and what the
others have that Thane does not.

**→ [Thane Beside React, Solid 2.0, ReactiveScript, Svelte and TSRX](comparison.md)**

---

## ReactiveScript's Rejected Programs

What Thane does with the programs that ReactiveScript's checker refuses, about writes and async values: 75
programs, each ported and built, and run when it builds.

**→ [ReactiveScript's Rejected Programs, in Thane](benchmarks/reactivescript-scenarios.md)**

---

## The Defect Benchmark

A coding agent builds the same features in React 19, Solid 2.0, Angular 22, ReactiveScript and Thane, and hidden
tests count the reactive-state defects in what it built: thirteen sets of sessions with three sizes of model, what the
sessions ran into, and what each set found in Thane.

**→ [The Defect Benchmark](benchmarks/defects.md)**

---

## The Agent Framework Benchmark

What it costs a coding agent to build one complete app in Thane, Astro, Vue, React, Next.js, SvelteKit, Angular and
ReactiveScript, and what a browser downloads of the result: Nolan Lawson's benchmark, run with Thane in it.

**→ [The Agent Framework Benchmark](benchmarks/agent-framework-benchmark.md)**

---

## Lint Rules

The lint rules (THANE400–THANE436) and the compiler's build errors (THANE006–THANE018) that catch silent failures
before they reach the browser.

**→ [Lint Rules](lint-rules.md)**

---

## API Reference

Complete API surface — all exports from `thane` and `thane/router`, the template markers, and types. (`thane/runtime` is the compiler's own entry: never import it.)

**→ [API Reference](api-reference.md)**

---

## Known Limitations

Compiler constraints, runtime constraints, browser requirements, and features not yet supported.

**→ [Known Limitations](known-limitations.md)**

---

## Examples

### E-Commerce App

A full walkthrough of the `example-apps/store/thane/` SPA — routing, state management, data fetching, cart, and component composition.

**→ [E-Commerce App Walkthrough](examples/e-commerce-app.md)**

---

## Contributing

Working on Thane itself: setting the repository up, its tests, how the compiler and the runtime are laid out, and the
contract between the two.

**→ [Contributing](contributing/README.md)** · [Setup](contributing/setup.md) · [Testing](contributing/testing.md) · [Architecture](contributing/architecture.md) · [Contracts](contributing/contracts.md)
