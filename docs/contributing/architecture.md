# Architecture

## Project Structure

```
src/
  compiler/                    # Build-time compiler (runs in Bun)
    cli/                       # CLI entry point, argument parsing, config resolution, runBuild, hot updates,
                               # thane check (check.ts), thane init and generate (scaffold.ts)
      prerender/               # thane build --prerender: opens each page the build wrote in a headless browser of the
                               # machine (browser.ts), and writes it again with the content the app showed (page.ts)
    plugins/                   # the build's plugin pipeline
      async-computed/          # Compiles computed(async …): the call of the runtime's async computed, each await wrapped;
                               # and the optimistic() calls in the function of an action
      component-precompiler/   # Resolves what a file can call and use, runs the binding compiler, mount-call optimiser
      global-css-bundler/      # Bundles .css file imports as string exports
      minification/            # Selector rename plan; HTML and CSS transforms and minifiers the compiler calls
      post-build-processor/    # Final output processing (assets, index.html and each static route's page, module
                               # preloads, gzip, size report, dev server)
      reactive-binding-compiler/ # Core: compiles html`` templates → DOM bindings (+ its tests)
      router-typegen/          # Generates .thane/types (route types, .css declarations)
      thane-linter/            # 28 lint rules (THANE400–THANE418, THANE420–THANE424 and THANE427–THANE436; 401, 402, 406, 407, 410, 416 retired) (+ its tests)
      tsc-type-checker/        # Type sync and TypeScript type checking at build start
    testing/                   # Shared helpers for build-through tests (not published)
    utils/                     # Shared compiler utilities (HTML parser, AST helpers, file scan, logger, what a called name is by its type)
    bundler.ts                 # The one module that calls Bun.build: a build's plugins, its messages, its metafile,
                               # the files it wrote, and the watch of `thane dev` and `thane serve`
    typescript.ts              # The one module that runs the TypeScript compiler, a process of its own: parses, programs
    typescript-transport.ts    # How it is reached under Bun on Linux and macOS
    errors.ts                  # Diagnostic codes (THANE006–THANE018, THANE200, THANE202, THANE203, THANE400–THANE438)
    types.ts                   # The compiler's own types: the build context, a component's definition
  contracts/                   # Names shared by the compiler and the runtime's compiled-output contract
    compiler/                  # Binding kinds, the code generator's result type
    runtime/                   # Runtime helper names, package entry specifiers
    syntax/                    # Framework function names the compiler and linter recognise
  runtime/                     # Browser runtime: an app bundles the part it uses
    signal.ts                  # signal(), computed(), linked(), effect(), batch(), untrack(), onCleanup() and ownership
    async-computed.ts          # the async computed (__ac), which only an app that writes computed(async …) bundles
    action.ts                  # action(), and the optimistic values of a call (__opt): only an app that imports action bundles it
    component.ts               # mount(), unmount(), registration factories, stylesheets; defineComponent() and
                               # definePage() throw
    css-scope.ts               # Scopes a component's stylesheet: at build time, or as the app runs for one the build does not know whole
    dom-binding.ts             # when() conditionals, and the attribute writes that take more than one statement
    list.ts                    # the rows of a repeat(): made, updated, moved and removed by key
    fragment.ts                # mounting a compiled fragment or slot (__mf)
    markers.ts                 # html, css, when(), repeat(): the template markers' types (they throw at run time)
    foreign.ts                 # SVG and MathML that a directive or a fragment places (__tf, __bf)
    ref.ts                     # ref()
    hot.ts                     # thane dev only: hot swapping and the signals kept through it
    router.ts                  # defineRoutes(), navigate(), isActive(), route matching, scroll restoration
    router-head.ts             # route heads (meta) and their tags
    router-search.ts           # typed search values
    prerendered.ts             # a page built with --prerender: its content stays on screen until the app's own takes
                               # its place, in one step (only such a build holds it)
    types.ts                   # Signal<T>, ReadonlySignal<T>, AsyncComputed<T>, Action<A>, ComponentRoot
    index.ts                   # 'thane': the public API barrel
    router-exports.ts          # 'thane/router': the router's functions
    internal.ts                # 'thane/runtime': the helpers compiled code imports
    hot-exports.ts             # 'thane/runtime/hot': the helpers only a thane dev build's compiled code imports

e2e/                           # End-to-end Playwright browser tests
  contract-app/                # Test components exercising the compiler ↔ runtime contract
  router-app/                  # Router-specific test app
  cart-app/                    # Cart functionality test app
  browser-error-app/           # Dev-server error relay test app
  hot-app/                     # Hot update test app (thane dev; a project of its own)
  meta-app/                    # Route heads and each static route's own page (a project of its own)
  prerender-app/               # A site built with --prod --prerender: what each page holds, and the app taking it over
                               # (a project of its own)
  prerender-single-app/        # An app without routes built with --prod --prerender (a project of its own)
  prerender-routes-app/        # Routes mounted alone, without a shell, built with --prod --prerender (a project of its own)
  hardening-app/               # One probe component per fixed defect, and the shapes around it
  findings-app/                # One probe component per reactivity finding; an open one is an expected failure
  scenarios-app/               # ReactiveScript's rejected programs that build, ported; one that misbehaves is an expected failure
  tests/                       # Playwright spec files
  .build/, .build-prod/        # Generated: the apps' development and production builds (ignored)
  test-results/                # Generated: Playwright output (ignored)

example-apps/
  benchmark/                   # js-framework-benchmark implementation (keyed reconciler stress test)
  store/thane/                 # E-commerce example app built with Thane (uses the checkout through `bun link`)
  store/react/                 # The same app built with React, for comparison

bench/                         # In-repo benchmark harness (bench/README.md)
  defects/                     # The defect benchmark: briefs, hidden tests, reference apps, and the harness that scores an agent's app (bench/defects/README.md)

AGENTS.md                      # The guide the package ships for coding agents
skills/thane/SKILL.md          # The same guide as a skill (`npx skills add timlouw/thane`), written by scripts/skill.ts

docs/                          # Developer documentation
  contributing/                # This guide: setup, testing, architecture, contracts
  assets/                      # Logo and images used by the README

scripts/                       # Repo maintenance scripts: app type checks, package surface check,
                               # size report, compiled-output snapshots
```

Unit tests sit next to the code they cover (`*.test.ts`); they are excluded from the published build.

## Compiler Pipeline

`runBuild()` (`cli/build.ts`) first resolves the project root (the nearest folder above the entry with a `tsconfig.json` or `package.json`) and scans the working directory, and the project root when it lies outside it, for `defineComponent()` and `definePage()` calls (`createBuildContext`, `utils/file-utils.ts`). A call in a template is a child component when the file declares or imports one of the components of that list under the name (`utils/component-resolver.ts`). A watch rebuild scans again in the component compiler's `onStart` (`refreshBuildContext`), updating the context every plugin holds; the source cache checks modification times, so only changed files are parsed again.

A production build then reads the modules the entry points reach for the runtime code the app does not use, before the bundler starts, because its constants are fixed then: the router's head renderer, guards, link handling, typed search, view transitions and what shows while a page is on its way (`routeTablesOf`, `router-typegen/route-head.ts`), and the list reconciler's row positions and key functions (`listFeaturesOf`, `reactive-binding-compiler/list-features.ts`, kept in the context as `lists`). `buildDefines` turns them into `__THANE_HEAD__`, `__THANE_GUARDS__`, `__THANE_LINKS__`, `__THANE_SEARCH__`, `__THANE_TRANSITIONS__`, `__THANE_LOADING__`, `__THANE_LOADING_BAR__`, `__THANE_ROW_INDEX__` and `__THANE_KEY_FUNCTIONS__`; a development build, `thane check` and a production build that `thane serve` rebuilds define them all `true`, since a change may add a route field or a list that needs them. It also defines `__THANE_DEV__`, `false` in a production build, which leaves the development checks out, and `__THANE_PRERENDER__`, `true` in a production build with `--prerender` alone, which keeps the code that takes a prerendered page over (`runtime/prerendered.ts`). The compiler checks each list it compiles against `lists` (`reconcilerArgs`, `codegen.ts`): a list that needs what the build left out, or one the read did not find, stops it (THANE202).

The build is then a **plugin pipeline** on Bun's bundler, registered in this order. `compiler/bundler.ts` is the one module that calls `Bun.build`, and what a plugin is given is that module's: it runs the `onStart` callbacks concurrently and waits for all of them before a file is loaded, and for each file the first `onLoad` callback that returns contents wins. An error a plugin gives for a file does not end the build, which goes on to the other files, and neither does an error of the bundler's own (an import that does not resolve, a syntax error): a build lists every one. It watches the project's folders itself for `thane dev` and `thane serve`, and builds again when a file the last build read has other content, or, looking once a second, when an install changed the packages. Three things it does because of how Bun works, each with its reason beside the code:

- **It names the entries itself** (`nameEntries`). Bun folds the code that an entry shares with its lazy pages into the entry when the entry's name has a hash, and then the entry and its pages all name each other: a change to one page renames them all. An entry named without a hash keeps that code in a chunk of its own, and gets its hash after the build.
- **It registers a resolver that answers nothing** (`asBunPlugin`). Without one, Bun does not read what a file with an unresolved import imports, and a build lists only some of its errors.
- **It looks a package up again when Bun says it is missing** (`installedSince`). Bun's bundler remembers for as long as the process runs that a package is not there.

1. **TSC Type Checker** (`onStart`) — syncs `.thane/types` (`syncProjectTypes`: the `.css` declaration file and one route-type file per `defineRoutes()` table), then makes the project's TypeScript program (`createProgram`, `typescript.ts`) over the sources with their template values typed, each given in the place of its file on disk (`template-types.ts`, for the checker only: content as `(value) satisfies ThaneContent`, a value in a tag as `ThaneAttribute`, a handler as `(handler) satisfies ThaneEventListener<'click'>`, any other event expression as `__thaneEventCall(expression)`), and a ref as `__thaneTag<'input'>()(ref)`, a `bind:` signal as `ThaneBind`, and the address of an `<a>` as `__thaneLink((value))`, whose type refuses a path that no route has: THANE437, `dead-links.ts`), and the diagnostics are mapped back to the source as written. Of these, the declaration of those types is its own, and its diagnostics are not reported. A diagnostic that refuses the argument of a call of a read-only signal (`TS2554` on `doubled(5)`) is reported as the build's own in its place (THANE419, `computed-writes.ts`), with the severity `lint` gives the code, and an error among those fails the build, strict or not. A signal put where its value was meant (`${count}`, `when(open, …)`) is reported the same way, in place of the type error (THANE414, `uncalled-signals.ts`). It reads each project source through the build's source cache, so that the rest of the build reads the same parse. The bundler waits for it. A failed sync fails the build under the `types-sync` label. Each check hands its program to the build's type source (`createTypeSource`, `utils/callee-kinds.ts`) until that build ends, which tells the rest of the build what an expression is by its type: `kindAt(file, start, end)` answers `signal` (what `signal()` returns), `readonly-signal` (what `computed()` returns, or a `ReadonlySignal`), `async-computed` (what `computed(async …)` returns), `builtin` (a function every signature of which a default library file declares: `label.trim`, `Date.now`), `function` (anything else that can be called) or `unknown` (not callable, `any`, a union of different kinds, or no check has run). The span is an expression where it is written, or a name where it is declared or imported; a fourth argument asks for a member of it (`['cart', 'total']` of the span of a `store`), and `has(file)` says whether the check read the file; `computedReads(file, start, end)` gives the signals that a computed declared with `computed(fn)` reads, for THANE419's fix. `referencesOf(file, start, end)` gives every place the project's sources name what a name declares, through an import, a re-export and an alias, for the rules that ask how an async computed or an action is used (THANE420, THANE421). The program is let go by a plugin of its own, registered last (`TypesEndPlugin`), because the bundler runs the `onEnd` callbacks in order and the post-build step compiles the hot updates in its own. Positions are those of the source as written; the type source maps them into the typed copy the checker read
2. **Thane Linter** (`onLoad` `.ts`) — runs the rules on the app's own component files, not on a file in `node_modules` or in the runtime's own sources (THANE414 and THANE434 on every file; THANE411 on files that call `mount()`; THANE403, THANE404, THANE405 and THANE433 on every file that holds an `html` or `css` template; THANE413 on every file that imports `thane` or `thane/router`; THANE418, THANE420, THANE424, THANE427, THANE429, THANE431 and THANE432 on every file that calls `computed()` or `linked()`; THANE435 on every file that calls `effect()`, and THANE428 on those and on one with an `onMount`; THANE430 and THANE436 on every file that calls `action()`, and THANE421 on those and on every file that waits; THANE422 and THANE423 on every file with an `await` or a `.then()`, `.catch()` or `.finally()`), giving each rule the source file, its path and the build's type source; then the check of the selectors that mean a component (THANE438, `component-selectors.ts`), which is given the project's components and reads the stylesheets the file imports; returns errors, otherwise nothing, so the next plugin loads the file
3. **Component Precompiler** (`onLoad` `.ts`, label `component-compiler`) — in any file that calls `computed()`, the async computeds (`async-computed/async-computed.ts`: `computed(async …)` becomes `__ac(…)` with each `await` wrapped, as edits on the file's parse, which the binding compiler applies with its own in a file with templates; a `for await`, a generator or an `await using` in one is THANE426); in any file that writes `.optimistic(`, the optimistic values of its actions (`async-computed/optimistic.ts`: `user.optimistic(next)` in the function given to `action()` becomes `_o(user, next)`, and that function starts with `const _o = __opt();`, as edits on the same parse; an `optimistic()` of an async computed anywhere else is THANE425); the mount-call optimiser for files without templates; `css`-only modules; for files with `html` templates: checks that no two components of the build share a selector (THANE013), resolves the components and fragments the file can call and use, calls the reactive binding compiler (`transformDefineComponentSource`), compiles `css` templates and strips the `html` tags. Under `thane dev` it also adds what hot updates need to every project module (see below). An exception becomes the file's build error
4. **Global CSS Bundler** (`onLoad` `.css`) — `transformCss` on the file (`:host-context`, statement at-rules, planned renames, minify in prod or strip comments in dev), exported as a string
5. **Minification** (`onStart`, prod only) — reads the project's sources and plans selector renames into `buildContext.selectorMap`. Templates and stylesheets are minified by the compiler where it emits them; emitted JavaScript is minified by the bundler and never edited
6. **Post-Build Processor** (`onStart`, `onEnd`, `onDispose`) — `onStart` empties the output directory (unless `emptyOutDir` is off; one outside the project, or a link, only when `--empty-out-dir` was written on the command line, `cli/out-dir.ts`; `thane dev` empties it before its first build only); `onEnd` copies the public folder and the assets, writes `index.html` with the entry `<script>` tags from the metafile and, in a production build, the own `index.html` of every route without parameters, with the route's head and a `modulepreload` link for each file the route needs (`module-preloads.ts`); with `--prerender` it opens each page it wrote (or the one page of an app without routes) in a browser and writes it again with the content the app showed (`cli/prerender/`); then it compresses, prints the size report and starts the dev server, or, on a rebuild, sends the open pages a hot update or a reload

Three more plugins have no part in compiling. `AnalyzePlugin` (with `--analyze`) writes the bundler's metafile into the project's `.thane` folder. `ReportPlugin` prints the bundler's own errors and the line that counts a failed build's errors. `TypesEndPlugin`, registered last, lets go of the type check's program.

### Hot Updates

`thane dev` updates the open pages in place (`plugins/component-precompiler/hot-modules.ts`, `cli/hot-updates.ts`, `runtime/hot.ts`).

- **What every module gets.** In a `thane dev` build, the precompiler appends to every project module the lines that
  register, in `globalThis.__thaneModules`, its namespace (a self-import) and the bindings it imports of each package,
  merged per package (`pkg:thane`; `packageImports`). Each top-level `const name = signal(…)` of a component's setup
  or of a module is wrapped as `__hotSignal(signal(…), 'name')`, the module's own with its key too. Each
  `registerGlobalStyles(…)` call becomes `__hotGlobalStyles('src/theme.ts', registerGlobalStyles, …)`, with its
  module's key (`keyGlobalStyles`). Both are imported from `thane/runtime/hot`. That entry holds what only a development
  build calls: a built app's bundle has none of its files, so a change to it changes no built app, not even the
  names its minifier picks. The module also registers the `import()` of each project module it imports that way
  (`lazy:src/page.ts`; `lazyImports`), and its last line tells the page that it has loaded (`__thaneHot.loaded`).
- **What the build records.** Which inputs changed, each module's imports at run time (`recordHotModule`), and which
  modules are component files that export nothing else (`isSwappable`).
- **The update.** `hotUpdatePlan` runs each changed module and every module that imports one, up to those component
  files, each after the modules it imports; a changed stylesheet runs the modules that import it. Each is bundled on
  its own as CommonJS, with every other import left to the page (`require('__thane_module__:src/store.ts')`), and sent
  with the package bindings it reads. It is compiled as the build compiled the file, with the type source of that
  rebuild's type check. Its `import()` of a project module is asked of the page
  (`globalThis.__thaneHot.import('src/page.ts')`; `pageLazyImports`), and the update names those modules. A change
  that reaches a module nothing imports (the entry) reloads the page.
- **The page.** It runs, in order, the updates of the modules it has loaded, when it has every package binding they
  read and, for each module they import with `import()`, the module or the `import()` of it that some module
  registered; it replaces each module's exports with the new ones. The update of a module it has not loaded (a lazy
  route's page) waits: when the page loads the module, from the build the page itself came from, the module's last
  line says so and its update runs then, reading the page's modules as they are by then. `__thaneHot.import` gives
  the module the page has, or loads it with the registered `import()` first. Each component registers again: the
  runtime (only while the page script's `__thaneHot` flag is set) mounts every live instance again with the new
  factory, each setup's signals starting from the old instance's of their names and its children's from the old
  children's, and replaces its stylesheet. The page tells the runtime which module runs (`__thaneHot.running`) and that it has run
  (`__thaneHot.ran`): the global stylesheets the module registers meanwhile take the place of the ones it registered
  before, in order, and the ones it no longer registers are removed (`hotGlobalStyles`).
- **The files of earlier builds.** The bundler removes, on each rebuild, the output files that the new build did not
  write again, and a page that hot updates left open still imports its lazy chunks by the names its own build gave
  them. The development server therefore gives every build a name (`DevServer.built`), which the page script holds
  and sends as it connects, and keeps each build's output files (hard links in `.thane/dev/<a name of the output
  folder>`, copies where that is another volume) for as long as a page that loaded from that build is connected; a
  request for a file that is gone from the output folder is answered from there. A page that connects from a build
  whose files are no longer kept, or that has not run the last update (it was away), is told to reload.

### One Component File

Inside the precompiler's `onLoad`, `transformDefineComponentSource` (`reactive-binding-compiler/index.ts`) compiles a component file from one parse of it. Each `const X = defineComponent(…)` in it is compiled on its own (steps 1 to 5), and so is each exported fragment (`` export const X = html`…` ``, into its `{ t, b }` value), with ids counted across the file; step 6 is the file's:

1. Find the component's selector (derived from the name it is declared under), and the initial values of the `const x = signal(literal)` declarations of its setup and of the module. Among the setup's, find the signals that still hold that value when the bindings start (`held-signals.ts`): the template holds the value, and step 5 writes no first value for them.
2. Collect the templates of the setup's return object, or the template it returns alone, read from the parse: local `html` fragments are inlined, `when()`'s narrowing form becomes the branch it means, its form for an async computed (`when(user, ready, { loading, failed })`, known by the type of its first argument) becomes one conditional for each state it is given, a ternary, an `&&` or a `.map()` of templates is reported with the directive to write (THANE404, `control-flow.ts`), `bind:` becomes its property and listener, templates passed as props are compiled as slots, and each child component call and imported fragment gets its placeholder comment (`<!--b0.-->`) as the text is read, from the components and fragments the precompiler resolved for the file. A setup returns once; THANE412 reports more.
3. Process each template (`template-processing.ts`, `repeat-analysis.ts`): parse it, find text, attribute, style, event and ref bindings, and compile `when()` and `repeat()` content as sub-templates, at any depth, including directives inside list rows. Each expression gets the list of the signals it reads (`extractSignalsFromExpression`, `utils/html-parser/binding-detection.ts`), through the file's template scope (`template-scope.ts`), which knows the setup's and the module's declarations and reads the helpers they call. A call of what the file does not declare as a signal or a function is what the build's type source says it is, for a file the type check read (`readOf` and `callsUnseen` in `template-scope.ts`): a signal is subscribed to under the text it is written as where that stays the same signal (`price`, `store.price`, `form.name`), a `builtin` adds nothing, and a function, a signal reached through something that changes (`todo.done()` in a row, `user().nick()`) and a member or a call with arguments that the check cannot place make the list the one entry `TRACKED`. A name of the file is asked for at its declaration, and so is a member of one in a template's expression, which is parsed apart from the file and may name a value under the parameter of a `when()` branch; a helper's body is asked by position, and any other expression of a template by the text it shares with a call in the file. A name the check cannot place, called without arguments in a template, is subscribed to as a signal, and the compiled binding function starts with a line that throws in a development build when the name has no `subscribe`. Without a type check of the file the scope goes by syntax: `TRACKED` for a call with arguments of an import or a member of one, of a function prop, or of a value the setup was given, and for a member of an import without arguments. For a `TRACKED` list, step 5 emits the binding's update inside `__track(…)`, an effect, in place of the subscriptions; a `when()` or a list over such an expression reads a signal that a `__track` writes.
4. Build the DOM model of each template as emitted (`dom-model.ts`, the browser's tree construction) and compute, for every bound node, the shortest path of DOM properties from its scope's starting nodes: the component template's elements, a branch's first node, a row element.
5. Generate the code (`codegen.ts`): the `__b` binding function, branch initializers and row factories. Lists at every level are emitted by one generator, `emitRepeat`. Each child is mounted by the innermost branch or row that holds its placeholder, with its props as the parent passes them (`child-props.ts`): a prop whose value reads a signal becomes a getter, the signals the props read go under the runtime's hidden key (`__pk`), and a prop that is followed as it runs, or that reads a list row, is kept in a signal of the parent's. A binding that reads a prop as a value (`props.label`) lists `_pf` among its signals, which the binding function declares from `__pf(_ctx.props)`.
6. Apply every change to the source as one list of edits: each component's registration call, static templates (`__tpl`, `__tpl1`…) and `__b`, and one import of exactly the runtime helpers the file's code uses, from `thane/runtime`.

## Runtime Architecture

The runtime is intentionally minimal:

- **Signals** — reactive primitives with push-based notification, deferred cascades and batching
- **Components** — registration factories (the lean one, and the full one that owns what a setup creates), scoped styles via `adoptedStyleSheets`; `defineComponent` itself only throws, as every call is compiled
- **DOM Binding** — conditional rendering (`when`) between comment anchors and keyed list reconciliation (`repeat`)
- **Router** — single-instance client-side router with History API, lazy loading, scroll restoration

The compiler generates a `__b(ctx, elements, cleanups)` function inside each component's return object that initializes all reactive bindings when the component mounts. The registration factory clones the template, lists the clone's elements before inserting it, and passes that list: compiled code reaches every node it binds by a compile-time path from one of those elements, never by id or by searching the DOM. The compiled-output contract is described in [Contracts](contracts.md).

---

← [Back to Contributing](README.md)
