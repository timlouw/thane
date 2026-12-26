# Compiler

Thane's compiler is a plugin pipeline on Bun's bundler that transforms your TypeScript components into optimized vanilla JavaScript at build time. This page explains how the compilation process works.

## Build Pipeline

Before the bundler starts, the build finds the project (the nearest folder above the entry file with a `tsconfig.json` or `package.json`) and scans the working directory, and the project folder when it lies outside it, for every `defineComponent()` and `definePage()`. That list is how the compiler recognises a child component call such as `${Card({ … })}` in a template. Under `thane dev` every rebuild scans again, so a component file added while it runs is recognised on the next rebuild; files that did not change are not parsed again.

A folder without its own `tsconfig.json` or `package.json` therefore builds as part of the enclosing project, whose type check and generated types then cover it; the build warns when that project lies above the folder `thane` runs in (a scratch app inside a repository, for example). Add a `package.json` to build such a folder on its own.

The bundler then runs these plugins, in this order:

```
Source (.ts, .css)
  │
  ├─ 1. Type Checker       → (build start) writes .thane/types, then runs the TypeScript check
  ├─ 2. Thane Linter       → 28 lint rules (THANE400–THANE436) on each component and entry file, and on a file that holds a template, imports thane, creates a computed, an effect or an action, or waits for a promise; two of them on every file; and the selectors that mean a component (THANE438)
  ├─ 3. Component Compiler → html`` → static template + __b() binding function; css`` compiled
  ├─ 4. Global CSS Bundler → .css imports → string exports
  ├─ 5. Minification       → (build start, prod only) plans selector renames from the sources
  └─ 6. Post-Build         → public folder, assets, index.html with the entry script, each parameterless route's page (prod), their content (--prerender), gzip/brotli, size report, dev server
  │
  ▼
Output (dist/)
```

- **Type Checker.** At the start of every build it generates the hidden type files in `.thane/types` (the `.css` declarations and the route types) and then type-checks the project with its own `tsconfig.json`, with each template value typed for its position: a handler for its event, content and attribute values, refs and `bind:` signals ([Templates](templates.md#what-a--takes)). The bundler waits for it. A type error fails the build, unless `--no-strict-type-check` makes type errors warnings; a computed called with an argument is a build error of its own ([THANE419](lint-rules.md#thane419)), reported in place of the type error, and so is a signal put where its value was meant, `${count}` or `when(open, …)` ([THANE414](lint-rules.md#thane414)). A project without a `tsconfig.json` ([THANE200](lint-rules.md#thane200)) and a source the check did not read ([THANE203](lint-rules.md#thane203)) stop the build either way. Its parse of each source is the one the rest of the build reads, and under `thane dev` every parse of a file that has not changed is kept for the next rebuild. Its program stays until the build ends: the linter and the component compiler ask it what a called name is (a signal, a `computed`, a function), for the build's hot updates too.
- **Thane Linter.** Runs the lint rules on each `.ts` file that defines a component or calls `mount()`, the rules about a template on every file that holds one, THANE413 on every file that imports `thane` or `thane/router`, and the rules about computeds, effects, actions and promises on every file that has one: a store, and a module of fragments, is checked like a component. The rules that ask where something is used (THANE420, THANE421) read the uses of every file from the type check. An error stops that file; warnings are printed.
- **Component Compiler** (log tag `component-compiler`). For each `.ts` file that holds an `html` template it replaces child component calls with anchors, compiles the component (see [Template Compilation](#template-compilation)), compiles its `css` templates and removes the `html` tags. A module that holds only `css` templates has them compiled too. In a file without templates that calls `mount(App)` once (usually the entry file), with a component it can name and no routes, it rewrites the call to a direct mount that leaves the router out of the bundle (not with `--prerender`, where `mount()` takes the page's content over). A component it cannot compile fails the build with the error, once. In any file, a store module among them, it compiles each async computed, `computed(async (signal) => …)`, so that the run is followed across each `await` ([Async Computeds](api-reference.md#async-computeds)). And the function of each action that shows an optimistic value: `user.optimistic(next)` in the function given to `action()` becomes `_o(user, next)`, and the function starts with `const _o = __opt();`, which is the optimistic values of that call of the action ([Actions](api-reference.md#actions)). An `optimistic()` written anywhere else is a build error ([THANE425](lint-rules.md#thane425)).
- **Global CSS Bundler.** Loads every imported `.css` file, applies the same stylesheet transforms as `css` templates, and exports the result as a string. A stylesheet that cannot be read fails the build.
- **Minification.** In production builds, decides before anything is compiled which component selectors can be shortened (see [Selector minification](#selector-minification)).
- **Post-Build.** At the start it empties the output directory (unless `--no-empty-out-dir`; one outside the project only with `--empty-out-dir` on the command line, see [The Output Folder](cli.md#the-output-folder)). At the end it copies the public folder and the assets, writes `index.html` with a `<script>` for each entry and, in a production build, the own `index.html` of every route without parameters, with the route's head ([How the head is written](routing.md#how-the-head-is-written)) and the scripts the route needs named ahead of the entry ([A page names its route's scripts](routing.md#a-page-names-its-routes-scripts)), with `--prerender` writes each of those pages again with the content the app shows on it ([Prerendering](cli.md#prerendering)), compresses the output with `--gzip`, prints the size report and starts the server for `dev` and `serve`.

Bun's bundler itself compiles the TypeScript, bundles, tree-shakes and, in production builds, minifies the JavaScript.

[`thane check`](cli.md#thane-check) runs the first four plugins over the same files and writes nothing: it collects what they report, and a file with an error does not end it.

## Template Compilation

The core transformation is converting `html` tagged templates into static DOM templates plus direct binding code.

### Input

```typescript
export const Counter = defineComponent(() => {
  const count = signal(0);
  return html`<button @click=${count(count() + 1)}>Clicks: ${count()}</button>`;
});
```

### Output

```javascript
// 1. Static template — parsed once, cloned for each instance
const __tpl = __T(`<button>Clicks: <!---->0<!----></button>`);

// 2. Component registration with binding function
export const Counter = __registerComponentLean('counter', () => {
  const count = signal(0);
  return ({
    // _ns: the clone's elements in document order, listed before it is inserted
    // _subs: what ends when the component is destroyed
    __b: (_ctx, _ns, _subs) => {
      // Each bound node is reached by a path computed at build time
      const _b0 = _ns[0].lastChild.previousSibling;
      // Signal subscription — updates only the text node
      _subs.push(count.subscribe(v => { _b0.data = v ?? ''; }, true));
      // Direct event binding: the call runs on the event
      _ns[0].addEventListener('click', () => { count(count() + 1); });
    },
  });
}, __tpl);
```

Key points:

- The HTML string becomes a static `<template>` that is cloned (not parsed) for each component instance. The signal's initial value (`0`) is already in it, written as text: for `signal('<b> & "c"')` the template holds `&lt;b&gt; &amp; "c"`, and the page shows the value as it is.
- An empty comment on each side of a text binding marks where it goes; the binding writes the text node between them.
- A binding writes its value as it starts, except a value the template already holds. Here the template says `0`, and nothing in the setup can have written `count` before the bindings start, so the code has no `_b0.data = count()`. The compiler leaves the write out only when the setup's text shows that: the signal is a `const` of the setup with a literal value, and every use of its name is a read (`count()`), or is in the template, in a function of the returned object (`onMount`), or in a function of the setup that is named only in those places. Anything else keeps the write: a signal the setup writes, passes on, keeps under another name or subscribes to, a handler the setup also calls or hands on, a module's signal, a `when()` branch and a list row (made later, when the signal may have changed), and `thane dev`, which gives a signal the value it had before a hot update.
- The compiler knows the shape of the DOM the browser builds from the template, so every bound element, text node and directive anchor is reached by a short path of DOM properties (`firstElementChild`, `nextSibling`, …) from the elements of the clone. Nothing is looked up by id or searched for at runtime, and compiled templates carry no generated ids.
- Each signal gets a direct subscription to the exact DOM node it affects — no diffing.
- What a binding subscribes to is decided here, from the calls in its expression. A signal or a function the file declares is read from the source. Any other call is what the type check says it is: a signal or a `computed` (`price()` from a store, `cart.count()`, `form.name()`) is subscribed to, a function of the language (`title.trim()`) reads no signal, and any other function, or a signal reached through a value that can change, makes the binding an effect that follows what is read as it runs (`__track`). [Signals, Functions and Their Types](templates.md#signals-functions-and-their-types) has the rules, and what happens without a type check.
- A child's props are decided the same way, prop by prop. One whose value reads a signal is passed as a getter, with the signals it reads beside it under a hidden key: `Label({ label: count() > 5 ? 'big' : 'small' })` compiles to `Label.__f(host, { get label() { return count() > 5 ? 'big' : 'small'; }, [__pk]: count })`. In the child, a binding that reads a prop (`${props.label}`) subscribes to what is under that key. A prop that is followed as it runs, or that reads the item of a list row, is kept in a signal of the parent's, which an effect writes. A prop that reads no signal compiles as written. See [Props That Read a Signal](components.md#props-that-read-a-signal).

A template whose markup the browser would rebuild differently from how it is written (text directly in a `<table>`, an `<a>` inside another `<a>`, non-option content in a `<select>`) is reported as THANE009 when a binding needs a position inside it. So is a template that ends inside a tag, a quoted value or a comment: a missing `>`, closing quote or `-->`.

## Binding Kinds

The compiler detects and generates different binding types from the contracts:

| Kind        | Source syntax                    | Generated code                                                   |
| :---------- | :------------------------------- | :--------------------------------------------------------------- |
| Text        | `${signal()}`                    | `signal.subscribe(v => textNode.data = v)`                       |
| Attribute   | `attr=${value}`                  | `__at(el, attr, v)`, which removes the attribute for `null` or `undefined`, or a property (`el.disabled = v`, `el.className = v`) |
| Class       | `class:name=${cond}`             | `el.classList.toggle('name', !!(cond))`                          |
| Two-way     | `bind:value=${signal}`           | the property's binding and a listener that writes the signal     |
| Style       | `style=${expr}`                  | `el.style.cssText = v`, or `el.style.setProperty(name, v)` per declaration |
| Event       | `@click=${handler}`              | `el.addEventListener('click', handler)`; modifiers are written into the listener |
| Ref         | `<input ${input}>`               | `input.el = el`                                                  |
| Conditional | `${when(c, a)}`                  | `__bindIf(start, end, signals, shown, markup, bind)`             |
| Branches    | `${when(c, a, b)}`               | `__bindIf(…)`, once per branch                                  |
| States      | `${when(user, a, { loading, failed })}` | `__bindIf(…)`, once per state, over the async computed's `loading()` and `error()` |
| Repeat      | `${repeat(...)}`                 | `__list(rows, anchor, create, key)`, which gives the function that shows items |
| Slot        | `${props.body}`                  | the parent's compiled template, mounted at a comment (`__mf`)      |

A branch sits between two empty comments, `start` and `end`; the two branches of a `when()` share the comment between them, and each state of an async computed's `when()` has two of its own. A list's rows go before its anchor comment. A ternary, an `&&` and a `.map()` of templates are not compiled: each is a build error (THANE404) whose message is the `when()` or the `repeat()` to write.

## Component Registration

The compiler emits one of two registration functions depending on what the component uses:

| Function                  | When emitted                                    |
| :------------------------ | :---------------------------------------------- |
| `__registerComponent`     | Component has lifecycle hooks, or its setup may create what the component owns: a `computed()`, a `linked()`, an `effect()`, an `onCleanup()`, or a call to a function that may create one |
| `__registerComponentLean` | None of those — minimal overhead                |

The lean variant (`__registerComponentLean`) leaves out the ownership code when no component of the app needs it. The runtime `defineComponent` only throws: every call is compiled into a registration, so one that runs means a component the compiler did not compile. A page's `definePage('/users/:id', setup)` is compiled into the same registrations: the pattern is for the types alone, and the selector derived from the page's name is written in its place, so a page costs what a component of its name and setup costs.

Compiled components import these helpers from `thane/runtime`, the compiler's own entry. Applications never import it.

## Child Components

A call to a known component inside a template, `${Card({ title })}`, is replaced at build time by the child's host element (`<card>`, or the selector with a hyphen after it when it is the name of an element of HTML: `<dialog->` for a component declared as `Dialog`), and the parent's binding function mounts the child into it. Where the browser's parser would not keep an element in that place (directly in a table row, inside `<svg>`), a comment stands there instead and the child's host replaces it at mount.

A call is matched to the component the file declares under that name, or imports under it (following re-exports and the tsconfig's `paths`). A file can declare several components; each is compiled on its own.

## Fragments

An `html` const used in a template of the same file is inlined where it is used. A fragment another module exports (`` export const Badge = html`…` ``) is resolved through the imports like a component: one without `${…}` is written out in place, and one with expressions is compiled in its own module into `{ t, b }`, its static template and a binding function closed over that module, which the importing template mounts before a comment placeholder (`__mf`). Its static templates are marked pure, so the bundler drops a fragment no template uses.

## CSS Processing

### Scoped Styles

Every selector of a component's `styles` is prefixed with the component's class selector:

```css
/* Input */
.card {
  padding: 1rem;
}
.card h1 {
  color: blue;
}

/* Output (for a component named `MyCard`) */
._my-card .card {
  padding: 1rem;
}
._my-card .card h1 {
  color: blue;
}
```

A production build does this to every stylesheet it knows whole: a `css` template without a `${…}`, written in `styles` or held by a `const` that only `styles` reads, and a `.css` file imported by its path. The app holds the finished text and no code that scopes one. Any other stylesheet (one with a `${…}`, one from another module's constant, one that `registerGlobalStyles()` adds too) is scoped as the app runs, by the same function (`src/runtime/css-scope.ts`), which adds about 1.5 KB to the app (0.6 KB in gzip). A development build scopes every stylesheet as the app runs.

Before that, every stylesheet (`css` templates and imported `.css` files) is prepared so the scoper can read it: `:host-context(X)` is rewritten to `X &`, `@layer a, b;` becomes one empty `@layer` block per name, `@charset` is removed, `@import` is removed with a warning, and comments are removed. See [Styling](styling.md).

### CSS File Imports

The **Global CSS Bundler** plugin transforms `.css` file imports into string exports:

```typescript
// Input
import styles from './card.component.css';

// Output
const styles = '/* contents of card.component.css */';
```

## Production Minification

A production build minifies three kinds of text, each by the tool that knows its language:

| What                                          | Minified by  | Where                                   |
| --------------------------------------------- | ------------ | --------------------------------------- |
| JavaScript, yours and every library's         | Bun          | while bundling                          |
| `index.html`                                  | the compiler | where it writes the page                |
| Stylesheets (`css` templates, `.css` imports) | the compiler | where it reads the template or the file |

**Thane never edits emitted JavaScript.** The output files are not read back, searched or patched, so nothing Thane does can change a library, whatever the library contains and however the bundle is split. A stylesheet is minified at the one point where the compiler holds it as CSS, not recognised afterwards by what a string looks like. A component's template is not minified on its own: development and production builds emit the same one, without the layout and the comments of your file, and with its tags as short as they can be written.

In a `css` template the substitutions are located by the TypeScript parser and carried over untouched, and the literal text keeps its escape sequences exactly as written (`content: "\\201C"`). In a template and in `index.html`, `<pre>`, `<textarea>`, `<script>` and `<style>` content is carried through as written, and whitespace elsewhere follows one rule (see [Templates](templates.md#whitespace)).

### Selector minification

Component selectors are replaced with shorter names (e.g., `product-card` → `a-b`). The **Minification** plugin decides which before anything is compiled: it reads the project's own TypeScript, stylesheets and `index.html` and renames a selector only when every appearance of its text is a place the compiler writes itself (see [Styling](styling.md#selector-minification)). The compiler then writes the short name where it writes a selector: the host element of a child component, the class its styles are scoped by, and the root tag in `index.html`.

## index.html

The **Post-Build** plugin writes your `index.html` into the output directory with a `<script type="module">` for each entry file, under its hashed name. You don't need to add `<script>` tags yourself. In production builds the file is minified, and when the app is split into chunks it names the ones its first page needs as `<link rel="modulepreload">`, ahead of the entry ([A page names its route's scripts](routing.md#a-page-names-its-routes-scripts)); a served development build (`thane dev`, or `thane serve` without `--prod`) also gets the small script that sends browser errors to the terminal.

## Route Type Generation

At the start of every build and every `thane check`, and with `thane types`:

1. Scans the project for `defineRoutes()` calls to extract route patterns and each route's `search` schema
2. Generates `.d.ts` files in `.thane/types/router/`
3. These types make `navigate()` autocomplete valid paths, hold the pattern `definePage()` is given to the app's
   routes, and type a page's `route.search`. A page's `route.params` comes from its own pattern, with no generated
   file

Run `thane types` to regenerate types manually, or they update automatically during `thane dev`, `thane build`, `thane serve` and `thane check`.

## Tree-Shaking

The compiler is designed for aggressive tree-shaking:

- Router code is eliminated if nothing imports from `thane/router`
- The style subsystem is eliminated if no component uses `styles`
- `registerGlobalStyles` is eliminated if never imported
- The async computed is a module of its own, bundled only by an app that writes `computed(async …)`
- `action()` is a module of its own, bundled only by an app that imports it, and what shows an optimistic value only by an app that writes `optimistic()`
- Lifecycle hooks are optimized away when absent
- The list reconciler's code that keeps each row's position is left out of a production build when no `repeat()`
  row has an `index` parameter, and its code for a key function when every list's key is a property's name
  (`key: 'id'`, or `(item) => item.id`, which is read as one). The build reads the lists of the modules the entry
  reaches before it starts. A production build that `thane serve` rebuilds keeps both, since a change may add a list
  that needs them
- What lets the `onMount` of a component in a list's row wait until the row is in the document is left out of a
  production build of an app without a `repeat()` or without an `onMount`, by the same read. `thane serve --prod`
  keeps it
- The parts of the router an app's routes do not use are left out of a production build the same way: the guard
  and redirect step without a `canEnter` or a `redirectTo`, the head renderer when the routes set no head field but
  `title`, typed search values without a `search` schema, link handling without a plain `<a href>`, the wait
  for a view transition without `viewTransition`. `thane serve --prod` keeps them all, for the same reason: a
  guard added while it runs has to run. What shows while a page is on its way is left out when no page loads its data
  and the table asks for nothing, or says `loading: false` (only the bar of it with a loading page of the app's own);
  a visitor sees that difference, so every build decides it alike, those of `thane dev` too
- Each component imports exactly the runtime helpers its compiled code calls

This is why a counter app is about 1 KB gzipped.

## Development Builds and Hot Updates

A `thane dev` build adds what hot updates need, and a production build has none of it:

- Each module registers its namespace in the page, and the bindings it imports of each package, for an update to
  import them from.
- Each `const name = signal(…)` at the top level of a component's setup or of a module is wrapped as
  `__hotSignal(signal(…), 'name')` (imported from `thane/runtime/hot`), so that the signal that replaces it starts
  from its value.
- Each `registerGlobalStyles(…)` call names its module, `__hotGlobalStyles('src/theme.ts', registerGlobalStyles, …)`
  (imported from `thane/runtime/hot`), so that the sheets a module registers when it runs again replace the ones it
  registered before.
- The build records each module's imports. When files change, it compiles the changed modules and every module that
  imports them, up to the component files, each on its own with its imports left to the page, and sends them; the
  page runs them and swaps the components. A change that reaches the entry reloads the page ([CLI](cli.md#thane-dev)).
- Each module registers the `import()` of every project module it imports that way, and tells the page when it has
  loaded. A module that runs again asks the page for what it imports with `import()`, and the update of a module the
  page has not loaded waits until the module loads.

← [Back to Docs](README.md)
