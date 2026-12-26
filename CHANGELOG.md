# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.3.0] - 2026-12-27

Everything here is measured from 0.2.0: what an app has to change, what is new, and what was wrong in 0.2.0 and is right now.

In short:

- **Loading and saving are part of Thane.** `computed(async (signal) => …)` loads a value, `action(async () => …)` saves a change, and `when()` shows loading, the value and the failure.
- **The router does what a site needs:** plain links, redirects and guards, page heads, search parameters, data loaded before a page shows, an error page, a bar while a page is on its way.
- **The build says what is wrong, and what to write instead.** 28 lint rules, typed templates, links checked against the routes, and `thane check` to run it all without a build.
- **`thane dev` updates the open page in place** and keeps its state, and `thane build --prod --prerender` writes each page with its content.
- **Apps are smaller.** In gzip, the benchmark app is 2,953 B (it was 3,825 B), an app of one component with styles 493 B (1,217 B), and an app of four small pages 3,909 B (4,627 B). On the operations of js-framework-benchmark the two versions are level.

### Breaking

#### Moving an app from 0.2.0

Components compiled by an earlier version, for example in a library, have to be built again.

| 0.2.0                                                                  | Now                                                                                              |
| :--------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------- |
| `html`, `css`, `when` and `repeat` are globals                         | `import { html, css, when, repeat } from 'thane'`                                                |
| `navigate`, `navigateBack` and `currentPath` are globals               | `import { navigate, navigateBack, currentPath } from 'thane/router'`                             |
| `mount({ component: App, target })`                                    | `mount(App, { target })`                                                                         |
| `mount({ component: App, router: { routes } })`, `id="router-outlet"`  | `mount(App, { routes })`, and `<router-outlet></router-outlet>` in the template of `App`         |
| `mount({ router: { routes } })`                                        | `mount(routes)`                                                                                  |
| `whenElse(open(), A, B)`                                               | `when(open(), A, B)`                                                                             |
| `<p ${when(open())}>Open</p>`                                          | `` ${when(open(), html`<p>Open</p>`)} ``                                                         |
| `repeat(rows(), row, empty, (item) => item.id)`                        | `repeat(rows(), row, { key: 'id', empty })`                                                      |
| `defineComponent('user-page', ({ route }) => …)`                       | `definePage('/users/:id', ({ route }) => …)`                                                     |
| `defineComponent('custom-button', setup)`                              | `const CustomButton = defineComponent(setup)`: the selector comes from the name                  |
| `component: () => import('./pages/home.js')`                           | `component: () => import('./pages/home.js').then((m) => m.HomePage)`                             |
| `'/about': { component, title: 'About' }`                              | `'/about': { component, meta: { title: 'About' } }`                                              |
| `.product-card { … }` in a stylesheet, for the component `ProductCard` | `product-card { … }`                                                                             |
| `mountComponent(App, …)`                                               | `mount(App, …)`                                                                                  |
| the type `ComponentHTMLSelector<P>`                                    | `Component<P>`                                                                                   |
| `thane typecheck`                                                      | `thane check`                                                                                    |
| `--target`, `--app`, and `target` and `app` in the config file         | take them out                                                                                    |

#### The tools

- **Each version of Thane builds with one version of Bun, this one with 1.5.0.** Bun is the bundler now, so another Bun could write another app. `thane check`, `build`, `dev` and `serve` stop on any other version and say how to install the right one ([CLI](docs/cli.md#the-bun-a-thane-builds-with)).
- **A project is checked by TypeScript 7.** It has removed some options of `tsconfig.json` (`baseUrl`, `moduleResolution: "node"`, `target: "ES5"`): each is an error that names it. A project that extends `thane/tsconfig.json` has none of them.
- **A type error fails the build.** 0.2.0 printed it and built anyway. `--no-strict-type-check`, or `"strictTypeCheck": false` in `thane.config.json`, prints it as a warning. These stop a build either way: a project without a `tsconfig.json`, or with one that cannot be read (THANE200), and a source that `tsconfig.json` does not include (THANE203).
- **esbuild is gone, and `--target` with it.** A build keeps the JavaScript an app is written in. The browsers are the ones they were: Chrome 120, Firefox 117, Safari 17.2, Edge 120 and later.
- **`thane/compiler` and `thane/compiler/cli` are removed.** Build with the `thane` command and `thane.config.json`. `thane/runtime` is for compiled code only: it changes with the compiler.

#### Templates

- **What a `${…}` takes is typed.** In content: text, a number, a boolean, nothing, or templates. In a tag: text, a number, a boolean or nothing. On an event: a handler for that event, or a call that runs on it. An object (which showed `[object Object]`), a promise and a signal without its call are errors where they are written ([Templates](docs/templates.md#what-a--takes)). `disabled`, `checked` and their like take `true` or `false`: `disabled=${busy() ? '' : null}` never disabled anything.
- **An `html` template is a `Fragment`,** a type `thane` exports. It was `any`, so code that used a template as a string no longer type-checks.
- **A template is written where the compiler reads it:** in a component, a `const`, another template, `when()` or `repeat()`. One that a function returns, or that stands in an object or an array, showed an empty place or its markup as text. It is THANE403.
- **An attribute is left out for `null` and `undefined`.** `aria-current=${id === selected() ? 'page' : undefined}` wrote `aria-current="undefined"`. `true` and `false` are still written as words, as `aria-expanded` takes them.
- **A space you write is on the page, and a line break between two tags is not.** `<b>Name:</b> ${name()}` in a row showed `Name:Ada`, and `<b>x</b> <i>y</i>` showed `xy` ([Whitespace](docs/templates.md#whitespace)). The content of `<pre>` and `<textarea>` is kept as written.
- **The empty template of a `repeat()` is one static element** (THANE011), and a row is one element, with nothing beside it (THANE007). Two rows with one key are an error in a development build, which names the key.

#### Components and routes

- **The class of a component's element is Thane's own: `_product-card`,** where it was `product-card`. A `Card` with a `<div class="card">` inside gave that `<div>` its `:host` rules. Address a component by its element, `product-card { … }`, and its own by `:host` (THANE438 reports the rest).
- **A component with the name of an element of HTML gets an element of its own,** `<dialog->` for `Dialog`. It was mounted in the browser's `<dialog>`, which is closed, and showed nothing. The host of a `Header`, a `Footer` or a `Nav` is therefore no longer the browser's element: `:host { display: block; }` makes it a block.
- **`thane` exports what an app uses.** Gone are the types `ComponentRoot`, `ComponentReturnType` and `MountOptions`, and from `thane/router` the functions `matchRoute`, `startRouter` and `stopRouter`, the types of the route table and its parameters, and the `Register` interfaces with their `declare module 'thane'`. Routes are typed by the files in `.thane/types`; delete what an earlier version left there (`.thane/router-types`, `__thane-router.generated.d.ts`).
- **A page that reads its route says which route it is:** `definePage('/users/:id', ({ route }) => …)`. `route.params.id` is a string, `route.params.idd` is a type error, and the route table takes the page at that pattern only. A component has no `route`: give it what it needs as a prop. The router gives a page no props, so a component that needs one is a type error in the route table.
- **A second `mount()` of routes throws in a development build.** It printed a warning and was ignored.
- **A route's key is its path,** or `notFound`, `error` or `loading`. Another key without a slash is a type error.
- **Route parameters are decoded,** `/users/ada%20lovelace` gives `ada lovelace`, and an empty one is none: `/users//posts` is no address of `/users/:id/posts`.
- **A click on `<a href="/about">` navigates in the app,** where it loaded the page again. The browser keeps a link with a `target`, `download` or `rel="external"`, one to a file or another site, and a click that a handler prevented.

#### Signals

- **An effect runs once for a `batch()`, after the page has been updated.** An effect that read two signals ran twice when a batch wrote both. It also runs again for its own first write to a signal that it reads.
- **A `computed()` is not a `Signal`.** Where a signal is asked for that can be written, a computed is a type error.
- **A component owns what its setup creates.** A `computed()` or an `effect()` of a setup ends with the component; in 0.2.0 it went on running.

#### Building and serving

- **A build empties only an output folder of its own.** `--out .` or `"outDir": "./src"` deleted what the folder held. A folder that holds the project, the entry, the HTML file or the assets is refused, and one outside the project is built into and not emptied, unless `--empty-out-dir` is on the command line ([The Output Folder](docs/cli.md#the-output-folder)).
- **A build writes through no link** in its output folder, in `.thane` or in the public folder. It stops, or leaves the file out, and names the link.
- **`thane dev` and `thane serve` answer to their own names:** `localhost`, an IP address, and the name `--host` gives. Start a server that is reached by another name with that name: `--host my-name.test`. `--host` takes a host name or an IP address and nothing else.
- **A build fails for what it left out before.** An asset that could not be copied, a stylesheet that cannot be read, and an `index.html` without a `</head>` each stop it.
- **`base` starts with a `/`, `http://` or `https://`,** and `envPrefix` is not empty.
- **`--analyze` writes to `.thane/metafile.json`,** and no longer into the folder that is deployed.
- **`thane dev --prod` is an error that names `thane serve --prod`.** It served a development build.
- **A flag that takes a value needs it.** `--entry --prod` set the entry to `--prod`, and `--port abc` gave a port that is no number: both stop the command. A bare `--host`, `--port`, `--base`, `--env-prefix` or `--legal-comments` stands for its default, also when the config file sets it, and of a flag given twice the last one counts.
- **`href()` and `navigate()` refuse a parameter that is empty, `.` or `..`:** a browser reads it as another address.

#### What the build refuses now

Each is reported with its place, what is wrong and what to write instead, and each has an entry in [Lint Rules](docs/lint-rules.md). `lint` in `thane.config.json` sets the severity of the codes from THANE400 on that are rules. Most of these built in 0.2.0, and the page was wrong without a word.

| Code                   | What it reports                                                                                                                                                    |
| :--------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| THANE006               | A `.value` or `?disabled` prefix, `onclick=${…}`, and what React, Vue, Angular and Svelte write in a tag: `className`, `key`, `v-if`, `(click)`, `on:click`         |
| THANE009               | Markup that a browser reads another way: a quote or a tag that is not closed, an attribute written twice, `<div />`, a block in a `<p>`, a `${…}` in a `<textarea>` |
| THANE010               | A `repeat()` row the compiler cannot read: `({ id }) => …`, a function given by its name                                                                           |
| THANE012, THANE013     | A name that the compiled code uses itself; two components of one app with one name                                                                                 |
| THANE014, THANE404     | A `when()` with anything but templates; a ternary, an `&&` or a `.map()` of templates, with the `when()` or `repeat()` to write                                    |
| THANE015 to THANE017   | An event modifier there is not (`@click.prevnet`); a value alone in a tag; a `bind:` or `class:` there is not                                                      |
| THANE018               | A signal that may be missing, read as if it were there: `props.label?.()`                                                                                          |
| THANE405, THANE433     | A template or a stylesheet chosen by a condition in a variable (it was a warning); `{name}`, `{{ name }}` or markup in a string, which show as text                |
| THANE408               | A component that is not the whole value of a `const`: a property, an argument, one side of a ternary                                                               |
| THANE412, THANE415     | A setup with two returns, of which one was shown; a key of the returned object that nothing reads (`onMoun`)                                                       |
| THANE413               | `html as h`: what the compiler finds by its name is imported under it                                                                                              |
| THANE414               | A signal without its call: `${count}`, `if (open)`                                                                                                                 |
| THANE417               | A value that a setup read once and a template shows: `const name = user().name`                                                                                    |
| THANE418, THANE432     | A signal that a computed writes, or makes                                                                                                                          |
| THANE419               | A computed that is called with a value, as if it could be written                                                                                                  |
| THANE420, THANE421     | A load or a save whose failure nothing shows                                                                                                                       |
| THANE422, THANE423     | A signal written after an `await` from an old value, or outside an `action()`                                                                                      |
| THANE424, THANE429     | (warnings) A `fetch` in an async computed that is not given its `signal`; an async computed whose function is given by name                                        |
| THANE425 to THANE427   | An `optimistic()` outside its action; a generator as an async computed; one async computed that reads another without `await user.load()`                          |
| THANE428               | A cleanup that an effect or an `onMount` returns: write `onCleanup()`                                                                                              |
| THANE430, THANE431     | An optimistic value worked out from its own computed; a computed that reads a `const` declared after it                                                            |
| THANE434               | A change inside what a signal holds, which updates nothing: `items().push(item)`                                                                                   |
| THANE435               | An effect that never comes to rest: `effect(() => count(count() + 1))`                                                                                             |
| THANE436               | A load written in an action that the app itself calls                                                                                                              |
| THANE437               | A link or a `navigate()` to a path that no route has                                                                                                               |
| THANE438               | A stylesheet or a template that names a component's class                                                                                                          |

THANE401, 402, 406, 407 and 410 are retired: the order of a component's keys, the form of a hook, an `id` like `b0`, several components in one file and a template from another file are all fine now. The codes THANE001 to 005, 100 to 102, 201, 300 and 301 are gone; no build ever reported one.

### Added

#### Loading and saving

- **`computed(async (signal) => …)` is a value that is loaded.** `user()` is the last value that loaded, `undefined` until there is one. `user.loading()`, `user.error()` and `user.reload()` are what they say, and `await user.load()` reads one from another. It starts when it is first read and loads again when a signal it read has changed, also one read after an `await`. The newest run wins: an older one has its `signal` aborted, and its answer never replaces a newer one. See [Async Data](docs/async.md).
- **`when(user, ready, { loading, failed })` shows it by its state.** `` ${when(user, (u) => html`<h1>${u.name}</h1>`, { loading: html`<p>Loading…</p>`, failed: html`<p>${user.error()?.message}</p>` })} ``. What has loaded stays on the page through a reload, and when a reload fails ([An Async Computed](docs/directives/when.md#an-async-computed)).
- **`action(async (…) => …)` is a change that is saved.** A call gives `true` when it worked and `false` when it threw, and never rejects. `save.pending()` and `save.error()` say how it goes. In it, `user.optimistic(next)` shows the new value at once, takes it back when the save fails, and holds it until the reload is in when it works. `{ key: id }` keeps the saves of two items apart ([Actions](docs/api-reference.md#actions)).
- **`linked(() => user()?.name ?? '')` is a signal that starts from another and can be written:** a form field over loaded data, or a selection that goes back to the first row when the list changes ([Linked Signals](docs/signals.md#linked-signals)).

An app that uses none of the four holds none of their code.

#### Templates

- **`when()` gives its branch the value:** `` when(user(), (u) => html`<p>${u.name}</p>`) ``, where `u` is typed without `null`. A branch may be a `when()` itself: `when(a(), A, when(b(), B, C))`. A branch may have any number of root elements, or be text or empty.
- **Two-way fields:** `<input bind:value=${email} />`, `bind:checked`. **Classes:** `class:active=${isActive('/about')}`.
- **The event modifiers `.once`, `.passive` and `.capture`,** beside `.prevent`, `.stop`, `.self` and the keys (`@keydown.enter`), in any combination.
- **Handlers are typed:** `e` in `@keydown=${(e) => …}` is a `KeyboardEvent`, and `e.currentTarget` is the element.
- **Element refs:** `const input = ref<HTMLInputElement>()`, `<input ${input}>`, and `input.el` from `onMount` on.
- **Templates shared between files:** `` export const Badge = html`…` `` in one module, `${Badge}` in another. And a template may be written in another as it stands.

#### Components

- **Slots:** a prop of the type `Fragment` takes a template from the parent, ``Panel({ body: html`…` })``, and the child places it as `${props.body}`.
- **Several components in one file.** One that is not exported is that file's own.
- **`onCleanup(fn)`** in a setup, an `onMount` or an effect runs `fn` when that ends, or before the effect runs again.
- **A setup may return its template alone,** ``defineComponent(() => html`…`)``, and a component without required props is called `Nav()`.
- **`@keyframes` belong to their component,** so two components can each have a `spin`. `:host-context(.dark)` works.

#### The router

- **A page can load its data before it shows:** `definePage('/users/:id', load, ({ data }) => …)`. `null` from the load shows the `notFound` route, an error the `error` route, and a click elsewhere aborts it ([Loading a Page's Data](docs/routing.md#loading-a-pages-data)).
- **A thin bar shows while a page is on its way,** when that takes more than 200 ms. An app has it when one of its pages loads data, or when the route table asks for it with `loading: { color: 'tomato' }`. `loading: { component: LoadingPage }` shows a page of your own in its place, and `loading: false` nothing ([While a Page Is on Its Way](docs/routing.md#while-a-page-is-on-its-way)).
- **Links are checked.** `<a href="/abuot">` is an error where the path is written, also when the link takes it from a variable, a list, a prop or another file. A link that a server answers says so: `rel="external"`.
- **Page heads:** `meta` sets the title, the description, the image, the canonical address and the tags that search engines and link previews read, with defaults for the site, fields of your own, and `setMeta()` for what a page learns later. A production build writes the head of each page into a file of its own ([Route Heads](docs/routing.md#route-heads)).
- **Redirects and guards:** `'/old': { redirectTo: '/new' }`, and `canEnter: () => signedIn() || '/login'`, which runs before the page's code is fetched ([Redirects and Guards](docs/routing.md#redirects-and-guards)).
- **An error route,** `error: { component: … }`, for a page that cannot be loaded or shown.
- **Search parameters with types:** `search: { page: searchNumber(1) }` on a route, and `route.search.page` in its page ([Search Parameters](docs/routing.md#search-parameters)).
- **Typed addresses:** `navigate('/users/:id', { id })`, and `href('/users/:id', { id })` for a link.
- **`isActive('/work/*')`** says whether the page is at or below a path, and **`markActiveLinks()`** gives the links to the present page `aria-current="page"`.
- **Page transitions of the browser:** `mount(App, { routes, transition: viewTransition })` ([Route Transitions](docs/routing.md#route-transitions)).
- **A page names the scripts of its route,** so the browser fetches them at once and not one after another.

A production build leaves out the parts of the router that an app does not use.

#### The command line

- **`thane check`** runs the type check, the lint rules and the template compiler, writes nothing, and ends with `Check passed.` or a count of the errors. `--json` prints one object for each diagnostic ([thane check](docs/cli.md#thane-check)).
- **`thane init my-app`** makes a project, and **`thane generate component user-card`** a component. `thane/tsconfig.json` holds the options a project needs.
- **`thane dev` updates the open page in place.** A changed component is swapped and its signals keep their values, and so do a changed store, helper and stylesheet. 0.2.0 built again and left the page as it was.
- **`thane build --prod --prerender`** opens each page in a Chrome, Edge or Chromium of the machine and writes what it shows into the page, so it is on screen before the script is, and can be read without JavaScript ([Prerendering](docs/cli.md#prerendering)).
- **A public folder:** the files in `./public` go to the root of the output: `robots.txt`, `favicon.ico`.
- **`lint` in `thane.config.json`** sets each rule to `"off"`, `"warning"` or `"error"`.

#### Documentation

- **`AGENTS.md`, a guide to Thane for coding agents,** ships in the package, is copied into a new project by `thane init`, and is a skill: `npx skills add thanejs/thane`. [Thane for Agents](docs/thane-for-agents.md) is the page for the people who work with one.
- **[SECURITY.md](SECURITY.md)** says what is supported and how to report a problem.
- **[Reactivity Rules](docs/reactivity-rules.md):** what an app has to get right for the page to follow its state, each with an example that builds and one that does not. The test suite builds them all.
- **[Thane beside other frameworks](docs/comparison.md),** and three benchmarks with their results: [defects in what a coding agent writes](docs/benchmarks/defects.md), [a whole app from one description](docs/benchmarks/agent-framework-benchmark.md) in eight frameworks, and [ReactiveScript's rejected programs](docs/benchmarks/reactivescript-scenarios.md) written in Thane.

### Changed

- **Thane bundles with Bun's own bundler.** Installing it downloads no bundler. A file's hash is in small letters (`main-k3jd92ls.js`), a shared chunk is named after its entry, and with `--no-hash-file-names` a chunk still has its hash.
- **Builds are faster and check more.** The example store builds for production in 0.65 s, where 0.2.0 took 0.85 s.
- **The same sources give the same files,** whichever folder they are built in.
- **A production build scopes a component's stylesheet itself,** so an app no longer ships the code for it.
- **Selectors are shortened in a production build.** 0.2.0 meant to, and never did.
- **The compiler runs none of an app's code.** 0.2.0 ran the condition of a `when()` to find the first branch; it is read now. An import with `{ type: 'macro' }` is refused.
- **Every diagnostic is printed once, in one form:** the file, the line and what is wrong as TypeScript prints it, then a `fix:` line and a link. All the mistakes of a build are listed at once, and an error of the command line is one line, without a stack.
- **A child is given what a signal gives, and follows it:** `Label({ text: count() > 5 ? 'big' : 'small' })` was the value at the start.
- **`thane serve` keeps the last good build on** while it builds, and after a build that failed.
- **Files are cached by what they are.** The files named by their content are kept for a year, and every other file is asked for again. In 0.2.0 an edited image could stay in the browser for a year.
- **`thane dev` and `thane serve` exit when their port is taken and there is no terminal to ask.** They waited for an answer.
- **What a page sends to the terminal of `thane dev` is printed as plain text,** cut at a length.
- **`.css` imports are typed by `thane` itself.** `"types": ["thane/client"]` is no longer needed.
- **A misspelled command, flag or key of the config file is named in a warning.** They were passed over.

### Fixed

Each of these was wrong in 0.2.0.

**Lists**

- Lists, conditions and components inside the rows of a list work at any depth. Their handlers never ran, and a component in a row's `when()` was missing.
- A list that is filled stays in the page. It was taken out while its rows were made: a search field beside it lost its focus, and an open `<dialog>` closed. A component in such a row runs its `onMount` in the page.
- A list that is reordered and changed at once shows every new value; rows after the third kept the old ones. So does one that loses a row while another changes.
- A row whose key is still there is kept, with what was typed in it, when the rows around it are new.
- A row that throws leaves the rest of the list working.
- Rows clean up after themselves when their list goes: a component in a row now gets its `onDestroy`.
- Clearing a list leaves its neighbours, such as the first `<option>` of a `<select>`.
- Handlers in a row run as they would on their own elements: from the inside out, `.stop` stops, `@focus` and `@mouseenter` run, `@keydown.enter.prevent` prevents Enter alone. A handler may be `async`, may read the row's index, and runs for a row whose item is `0`, `''` or `false`.
- A row shows a constant, a value of the setup, and a signal in the middle of its text: `${item.id}: ${item.label + suffix()}`.
- A row's attribute that reads a signal is written as elsewhere: `disabled=${off()}` disabled every row.
- `repeat()` rows that read a method of the item, give a child a template literal, or take no parameter no longer throw.

**Templates**

- A function in a template follows the signals it reads, wherever it is written: `${total()}`, `${format(price())}`, `${cart.count()}`, and a getter, `${cart.count}`. Some threw as the component mounted, and the others never changed.
- A `when()` branch with several elements hides them all, and an element with a hyphen in its name keeps it.
- A fragment that is used twice is shown twice.
- A `<select>` shows its value when its options come from a `repeat()`.
- What a list or a `when()` puts into an `<svg>` is drawn.
- `style="width: ${w()}px"` keeps its `px`, and `!important`, `--name: ${value()}` and whole declarations work.
- `&amp;` in an attribute beside a `${…}` is an `&`, and the other words of a `placeholder` stay.
- A quote, a brace or a template literal in a `${…}` no longer ends it, backslashes stay, and `\${x}` is text.
- `` when(open(), (html`…`)) ``, as a formatter writes it, builds.
- A signal's first value is shown as text, whatever characters it holds: `signal('<b>new</b>')` was markup.
- A handler such as `@click=${remove(item.id, () => log())}` in a row runs `remove()`; it ran `log()`.
- A setup variable may be named `r` or `ctx`.

**Components and signals**

- A setup may return `{ template }`, `({ … })` or `{ … } as const`; the component showed nothing. A function in the setup that returns an object no longer hides `onMount`.
- A component with styles has them when it is mounted in its own file, and a module may hold `css` templates alone.
- Two calls of `mount()` in one file, an import of `thane/router` above that of `thane`, two imports on one line, a comment with `defineComponent(` in it, and a folder with `scripts` in its name no longer break a build or a page.
- A computed read inside a `batch()`, or before it has been told of a change, has the new value.
- A computed that throws as it runs again is reported; the page kept the old value without a word.
- Signals that set each other in a circle stop with an error that says so, in a development build. The browser ran out of stack.
- An `onDestroy` that throws no longer leaves the row on the page.

**Styles**

- A production build keeps the spaces of `calc(10px + 5px)` and of `.a :hover`, and escapes such as `content: "\\e900"`.
- A rule after `@import`, `@layer a, b;`, `@charset` or `@namespace`, after a string that ends in a backslash, and after an apostrophe in a comment stays inside its component. It applied to the whole page. `@import` in a component's stylesheet, which browsers ignore, is taken out with a warning.
- `:host(:not(.x).y)` keeps its condition.

**The router**

- The page on screen stays until the next one has arrived. It was empty meanwhile, and the footer jumped up.
- A page that loads slowly no longer shows over the one that was asked for after it.
- `/about/` is `/about`, and `/über` is found.
- A first visit to `/docs#install` ends at the section, also when the page's code is loaded.
- The scroll position is written when the scrolling ends, and not at each frame, after which browsers ignore a click on a link for a while.
- A page that throws leaves nothing behind for the next: its class stayed on the outlet.
- A page may call `navigate()` in its own template without a type error, and two route tables in one project keep their own paths.

**Building and serving**

- A production build changes no text of a library. It took the spaces and line breaks out of template literals in packages, which broke Firebase.
- The line breaks of an inline `<script>` in `index.html` stay; a `//` comment took the rest of the script with it.
- An app with two shared chunks builds with `--no-hash-file-names`.
- The script is written into `index.html` when the entry comes from `thane.config.json`.
- `import.meta.env.THANE_API_URL` has a type and is `undefined` when it is not set. The page stopped.
- The servers find files with a space or an accent in their name, send fonts, icons, video and WebAssembly with their type, open `/users/jane.doe` as a page, and answer a request that fails with a plain error.
- A `thane.config.json` that is not JSON is reported by its name.
- `thane --help` prints the help in a project with a config file. It ran a build.
- A component file that is added while `thane dev` runs is found without a restart, and a folder that is deleted from the assets goes from the output too.

### Internal

- The compiler edits a file at the places its syntax tree gives, in one pass, and asks TypeScript what a name is. 0.2.0 matched text in several places, and compiled some files twice. [Architecture](docs/contributing/architecture.md) and [Contracts](docs/contributing/contracts.md) describe what it writes now.
- `src/compiler/typescript.ts` is the one module that runs TypeScript, and `src/compiler/bundler.ts` the one that calls `Bun.build`.
- The unit suite has 3,280 tests and the browser suite 1,262, in Chromium, Firefox and WebKit, against development, production and prerendered builds. `bun run verify` runs them, and CI runs it on each pull request and each push to master.
- The docs are tested: every example is built, an example of a mistake has to fail with the code it names, and every code and every export has its entry.
- Tools: `bun run size`, `bun run check:exports`, `bun run snapshot:output` with `snapshot:compare`, and beside the benchmark harness `bench:micro` (the script time of each operation), `bench:same` (whether two bundles are one code), `bench:first-paint`, and `bench:remote`, which measures on another computer ([bench/README.md](bench/README.md)).
- `bench/defects` holds the defect benchmark: seven app descriptions, a reference app in each framework, and the hidden tests they are scored by.

## [0.2.0] - 2026-09-15

The first release after the September 2026 performance spike and bug audit. Breaking changes: a `:`-prefixed attribute is a build error (THANE006) instead of a literal attribute, a `repeat()` row template with more than one root element is a build error (THANE007) instead of a slow fallback, and `whenElse()` branches and `when()` content are compiled as sub-templates, which changes what nested directives inside them can do (more), not the syntax.

### Added

- `bench/`: a self-contained benchmark harness that builds the js-framework-benchmark app from the working tree, drives it in Chrome, and records the same trace-derived total, script, paint and memory metrics as the official runner. `bun run bench --label <name>` measures a build and `bun run bench:compare <a> <b>` compares saved labels with a significance test; `--interleave` measures two builds in alternating iterations for a fair A/B.

### Performance

Measured with the in-repo harness against the previous release on the js-framework-benchmark operations, both builds interleaved in one session (script time, medians): select row 0.26x, partial update 0.59x, append rows 0.83x, replace rows 0.91x, create rows 0.93x, clear rows 0.93x, create 10,000 rows 1.02x; geometric mean 0.77x. Heap after creating 1,000 rows 0.95x.

- Every write compiled into a `repeat()` row (and expression bindings at component level and inside conditionals) keeps the last value it wrote and skips the DOM write when a re-evaluation produces the same value. Creating rows no longer issues `setAttribute('class', '')` per row when the class starts empty.
- A row attribute of the form `signal() === item.<key> ? 'on' : 'off'` (also `!==`, or the operands swapped), where `<key>` is the repeat's trackBy property, is driven by one subscription on the list that rewrites only the two affected rows, instead of one subscription per row. Rows still compute the value when created.
- Sole-content text bindings in rows write `Text.nodeValue` on update, resolving the text node lazily on the row's first update; creation still uses `textContent`.
- Dynamic `class` attributes on HTML elements are written through `className`; inside `<svg>` they stay on `setAttribute`.
- Appending items to a non-empty `repeat()` list takes a fast path that creates only the new rows, and the container is no longer detached and re-attached for appends.
- Unsubscribing from a signal is constant time; tearing down a list of subscribed rows no longer moves O(n²) array elements.
- Delegated row event listeners dispatch by the row child the event came through instead of running a containment probe per handler.

A second round, measured the same way against the build above: create 10,000 rows 0.88x, append rows 0.91x, partial update 0.86x, create rows 0.97x (30 interleaved iterations), everything else the same; geometric mean 0.96x. Heap after creating 1,000 rows 0.97x. Combined with the round above, script time is about 0.74x of the previous release.

- `repeat()` rows that need no per-row cleanups (no subscriptions, nested directives or child components) are cloned in batches of 16 from a fragment built once per list, and bound and inserted per batch instead of per row.
- Those rows no longer carry an update closure. The row's record holds the last-written value per binding and its lazily resolved text nodes, and one update function per list re-navigates from the row element; rows also share one empty cleanups array. Heap after creating 1,000 rows drops by about 5%.
- Reconciling a list against an array of the same length matches rows by position before deriving keys: an identical item needs nothing, an item whose key matches the row at that index is updated in place, and only a moved row falls through to the keyed paths.
- Unsubscribing from a `computed()` is constant time, like plain signals.

A third round, measured the same way: swap rows 0.70x (0.60 to 0.41 ms), partial update 0.83x, everything else the same; geometric mean 0.94x. Across the three rounds, script time is about 0.70x of the previous release.

- Reordering a list of the same length compares each row with the item at its index before deriving a key, so a swap of two rows in a list of 1,000 costs two lookups instead of a key derivation and a lookup per row.
- The shared update function of lean rows navigates to a bound element only inside the guard of a binding that changed; an unchanged binding costs one compare.

A fourth round, measured the same way against the build above (30 interleaved iterations on the creation and update benchmarks): every operation "same"; geometric mean 0.98x. The bug fixes above cost nothing on the benchmark app, whose bundle is byte-identical through the fallback removal, developer-id and props changes.

- The keyed reconciler builds its key map lazily: creating rows no longer inserts every row into a Map; the map is built the first time an operation needs many lookups, and a handful of lookups (a selection, a swap) scan the rows instead.

### Fixed

- `repeat()` rows with an attribute binding on an item element, such as `<tr data-id=${item.id}>` or `<a href=${item.url}>`, compiled to the fallback renderer, which re-renders every row's HTML on each change. They now use the optimised row path, and an attribute that mixes a signal with item data on an element below the row root is written to that element instead of the row element.
- A developer `id` on a bound element inside a `repeat()` row no longer forces the list onto the fallback renderer; the `id` is kept.
- The build no longer fails with `ENOENT` when emptying an existing output directory given as a `./`-prefixed path under Bun 1.4 on Windows.
- `when()` blocks now compile their content as a full sub-template. Event handlers on elements inside a `when()` block were never bound, a `whenElse()` or `repeat()` inside a `when()` block corrupted the surrounding template (a nested `repeat()` crashed at mount), an event handler inside a `when()` block truncated the content that followed it, and a binding inside a nested `when()` registered a phantom binding on the outer block.
- `whenElse()` initialises nested `when`/`whenElse` blocks from the branch they belong to; the else branch previously received none and the then branch received both.
- Conditions that cannot be evaluated at compile time (local non-signal values, signals without a known initializer) defer branch selection to mount instead of pre-rendering the else branch.
- Runtime helpers used only inside nested directive branches (for example a `when()` inside a `whenElse()` branch) are now imported.
- Child components mounted inside a directive nested in a `whenElse()` else branch are set up by the correct branch initializer.
- `computed()` no longer drops a change notification when another subscriber reads the computed before its deferred notification runs.
- The HTML parser tracks nested object-literal braces inside template-literal expressions.
- Template parse diagnostics no longer call an unbound logger method.
- `when()`, `whenElse()` and nested `repeat()` inside a `repeat()` row now see the row's item and index: conditions, branch templates and inner lists read them through row-scoped signals, so a row updates its nested directives when its item changes. Row event handlers that do not mention the item (a plain function reference, or an arrow that only calls a component function) are attached and called with the event.
- Form and state attributes (`value`, `checked`, `selected`, `disabled`, `open`, `hidden`, `readonly`, `required`, `multiple`, `indeterminate`, `muted`) are written as DOM properties, so `checked=${false}` unchecks and `value=${name()}` moves the field's live value; the static template ships no attribute for a bound boolean. `null` and `undefined` render as empty text instead of the words.
- One attribute grammar: static text around an expression is kept (`class="btn ${kind()}"` writes `btn primary`), `style=${expr}` writes `cssText`, `style="color: ${c()}"` binds the property, and a `:`-prefixed attribute is a build error (THANE006) instead of a literal attribute named `:src`.
- The string fallback row renderer is gone. Every `repeat()` list, including one inside a `when()` or `whenElse()` branch, uses the keyed row path with cloned templates, guarded updates and delegated events. A row template with more than one root element, or none, is a build error (THANE007) that says what to wrap; a row that is only a `whenElse()` is named as such. Rows whose only binding is a component signal were left unbound by the clone-only path; they are bound now.
- Developer `id` attributes are kept on attribute- and style-bound elements and on `whenElse()` branch roots (previously the compiler's id won, or the branch never hid). Generated code refers to such elements through a derived variable, so an id can neither shadow a component variable nor need to be a valid identifier.
- `props.count()` read directly in a template is a tracked signal read, as the Components doc shows; `const count = props.count` is no longer needed.
- `${index}` bindings follow the row: after a reorder or a removal, every row at a new position is refreshed. Lists without an index binding do no extra work.
- The router mounts the route again when only the query changes (`navigate('/a?x=2')` from `/a?x=1`), so `route.searchParams` is current; a hash-only change keeps the instance. Persisting the scroll position no longer rewrites the history entry's URL to the bare pathname, so browser back returns to the full URL.
- Compiler exceptions fail the build with the diagnostic instead of shipping the component uncompiled.

### Changed

- TypeScript updated from 5.9 to 6.0.3, the last release that ships the JavaScript compiler API the Thane compiler and linter are built on. TypeScript 7 (the Go-native compiler) does not expose that API until 7.1 and is not yet a drop-in replacement.
- Toolchain: Bun 1.4.2, esbuild 0.28, Playwright 1.63, Prettier 3.9, `@types/bun` 1.4 and `@types/node` 26.
- Repository layout: documentation lives in `docs/` with the contributing guides under `docs/contributing/`; the benchmark and both store example apps live under `example-apps/`; e2e builds and Playwright output stay under `e2e/`.
- The Thane store example depends on the framework through `bun link` instead of copying the repository into its `node_modules`.
- Compiler: type sync and type checking are scoped to the project that owns the entry point instead of the current working directory, so building from the repository root no longer writes `.thane` folders into unrelated projects.
- The benchmark app depends on `example-apps/benchmark/thane.tgz`, produced by `bun run test:benchmark`, instead of a version-numbered tarball that went stale on every release.
- Documentation: the CLI reference now lists the real flag spellings and the JSON/JSONC config file format; directive docs describe nesting inside `when()` blocks and compile-time branch selection.

Entries for earlier releases were not recorded.
