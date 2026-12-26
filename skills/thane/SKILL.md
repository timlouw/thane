---
name: thane
description: How to start, write, check and run an app in Thane, the TypeScript UI framework (the packages `thane` and `thane/router`). Read it whole before you write or change Thane code.
---

This is the installed package's `AGENTS.md`, word for word: there is no need to read that one too.

# Thane

Thane is a TypeScript UI framework: signals for state, and `html` templates compiled into DOM updates. Nothing re-renders: a component's setup runs once. No JSX, hooks or classes. Run `thane check` after every change.

This page is the manual: every form, every type, [how to start, run, build and publish
it](#start-run-build-publish), and the common errors with fixes. The package's README, types and source add nothing an app needs. The examples are one app.

**Where data loads.** What a page is about loads in the page's `load`, before it shows:
`definePage(pattern, load, ({ data }) => …)`. What loads again while it is on screen (a search, a list that is
edited) is a `computed(async …)`. Never load in an action, `onMount` or a setup.

```ts
// app/todos.store.ts
import { action, computed, effect, signal, untrack } from 'thane';

export type Todo = { id: number; title: string; done: boolean };

// Set for the build: THANE_API_URL=https://api.example.com thane build --prod. A visitor can read it: no secrets
export const api = import.meta.env.THANE_API_URL ?? '';
export const send = async (path: string, init: RequestInit) => {
  const response = await fetch(api + path, init);
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
  return response;
};

export const openOnly = signal(false); // openOnly() reads, openOnly(next) writes, and notifies when the value differs (Object.is)
// An async computed loads its value: todos() is undefined until then; todos.loading(), todos.error() (an Error),
// todos.reload(), await todos.load(). Reads are followed across each await
export const todos = computed(async (signal) => {
  const response = await send(`/api/todos?open=${openOnly()}`, { signal }); // aborted when a newer run starts
  return (await response.json()) as Todo[];
});
export const shown = computed(() => todos() ?? []);
export const left = computed(() => shown().filter((todo) => !todo.done).length);

// An action saves a change. A call never rejects: toggle.pending() while one runs, toggle.error() until the next.
// todos.optimistic(…) shows the user's choice until the save throws, or returns and todos has loaded again (it
// reloads todos). The key names what is set: its latest choice shows, whichever save answers first
export const toggle = action(async (todo: Todo) => {
  const done = !todo.done;
  todos.optimistic((rows) => rows.map((row) => (row.id === todo.id ? { ...row, done } : row)), {
    key: `done ${todo.id}`,
  });
  await send(`/api/todos/${todo.id}`, { method: 'PUT', body: `${done}` });
});
export const added = signal('');
export const add = action(async (title: string) => {
  await send('/api/todos', { method: 'POST', body: title });
  added(title); // after an await: in an action
  todos.reload();
});

// effect: runs now and when a signal it read changes; untrack() reads without following
effect(() => localStorage.setItem('todos', `${left()} left of ${untrack(() => shown().length)}`));
```

```ts
// app/todo-list.component.ts
import { batch, defineComponent, html, onCleanup, ref, repeat, signal, when, type Fragment, type ReadonlySignal } from 'thane';
import { add, added, left, openOnly, shown, todos, toggle } from './todos.store.js';
import styles from './todo-list.component.css'; // or styles: css`…`; both scoped

// A signal prop is typed Signal or ReadonlySignal
const Badge = defineComponent<{ count: ReadonlySignal<number> }>(({ props }) => html`<b>${props.count()}</b>`);

// `export const Name` gives the selector (todo-list). Props are the generic; a Fragment prop is a slot.
// Read a prop where it is used, props.heading: what a setup works out from one is a computed(() => …), not a const
export const TodoList = defineComponent<{ heading: string; footer?: Fragment }>(({ props }) => {
  const draft = signal('');
  const input = ref<HTMLInputElement>();
  const save = () => {
    if (draft().trim()) add(draft().trim());
    batch(() => {
      // notifies once
      draft('');
      openOnly(false);
    });
  };
  const empty = html`<li class="empty">None</li>`; // a fragment: a const, placed as ${empty}

  return {
    template: html`
      <h1 title="${props.heading}: ${left()} left">${props.heading} ${Badge({ count: left })}</h1>
      <form @submit.prevent=${save}>
        <input ${input} bind:value=${draft} @keydown.esc=${draft('')} />
        <button disabled=${draft().trim() === ''}>Add</button> ${added()}
        <label><input type="checkbox" bind:checked=${openOnly} /> Open</label>
      </form>
      ${when(
        todos,
        html`
          <ul class:busy=${todos.loading()}>
            ${repeat(
              shown(),
              // Plain names, the item and its index: not ({ title }) =>
              (todo, index) => html`
                <li class:done=${todo.done} style="opacity: ${todo.done ? 0.5 : 1}" @click=${toggle(todo)}>
                  ${index + 1}. ${todo.title}
                </li>
              `,
              { key: 'id', empty },
            )}
          </ul>
        `,
        { loading: html`<p>Loading</p>`, failed: html`<button @click=${todos.reload()}>Retry</button>` },
      )}
      ${when(left() === 0, html`<p>All done</p>`, html`<p>${left()} left</p>`)}
      ${when(toggle.error() ?? add.error() ?? todos.error(), (error) => html`<p>${error.message}</p>`)}
      ${props.footer}
    `,
    styles,
    onMount: () => {
      const focus = () => input.el.focus(); // a ref's element exists from onMount
      focus();
      window.addEventListener('focus', focus);
      onCleanup(() => window.removeEventListener('focus', focus)); // runs on destroy
    },
  };
});
```

```css
/* app/todo-list.component.css */
.done {
  text-decoration: line-through;
}
```

In a template:

- Content `${…}` takes text, a number, a template, a child component call, `when()` or `repeat()`. A ternary or `??`
  of text is a value; `c && 'text'` shows `false`.
- `name=${…}` binds an attribute (`null` or `undefined` leaves it out; `disabled` and such take a
  boolean), `class:name=${condition}` toggles a class, and `bind:value` takes a `Signal<string>` itself,
  `bind:checked` a `Signal<boolean>`.
- A label names its field by `for`: around a `<select>`, the options' text is in its name too.
- A line break leaves no space between two elements, or beside a `when()`, list or component: write
  `</b> ${when(…)}` on one line.
- `@event=${…}` takes a handler (`${save}`, `${(e) => …}`) or an expression that runs on the event (`${draft('')}`).
  `e.currentTarget` is typed; in a row, cast `e.target`. Modifiers chain (`@keydown.enter.prevent`): `.prevent`,
  `.stop`, `.self`, `.once`, `.passive`, `.capture`, and the keys `.enter`, `.tab`, `.delete`, `.esc`, `.escape`,
  `.space`, `.up`, `.down`, `.left`, `.right`.
- A `repeat()` row is one element or one child component call; `key` is a property's name or `(item) => id`. A child given the row's item is mounted again for a new item object: keep a row's state in the list's component
  or a store.
- In `` when(value, (v) => html`…`) `` `v` is the value while truthy (not `0`, `''`); given `todos` itself, what
  it loaded. A hidden branch's components are destroyed.
- `when(todos, ready, { loading, failed })` keeps `ready` while `todos` loads again, and when a reload fails: show
  `todos.error()` too.

```ts
// app/routes.ts
import { defineRoutes, searchNumber, searchString } from 'thane/router';
import { Failed, NotFound } from './shell.component.js';
import { todos } from './todos.store.js';

export default defineRoutes(
  {
    '/': { component: () => import('./todo.page.js').then((m) => m.HomePage), meta: { title: 'Todos' } },
    '/todos/:id': {
      component: () => import('./todo.page.js').then((m) => m.TodoPage),
      meta: (route) => ({ title: `Todo ${route.params.id}` }),
      search: { page: searchNumber(1) }, // ?page=2 is route.search.page, no number is 1; also searchFlag, searchOneOf
      canEnter: async () => (await todos.load()).length > 0 || '/', // true, false or a path
    },
    '/users': {
      component: () => import('./users.page.js').then((m) => m.UsersPage),
      meta: { title: 'Users', description: 'Everyone' }, // also image, canonical, robots, jsonLd
      search: { q: searchString(''), sort: searchString('name') },
    },
    '/users/:id': { component: () => import('./users.page.js').then((m) => m.UserPage) },
    '/all': { redirectTo: '/' },
    notFound: { component: NotFound },
    error: { component: Failed }, // a page that did not load
    loading: { color: 'teal' }, // the bar meanwhile, or { component: Loading }
  },
  { meta: { siteUrl: 'https://todos.example', title: 'Todos', titleTemplate: '%s | Todos' } }, // the site's own head
);
```

```ts
// app/users.page.ts
import { computed, definePage, effect, html, repeat, signal, when } from 'thane';
import { href, setMeta } from 'thane/router';
import { api, send } from './todos.store.js';

type User = { id: number; name: string };

export const UsersPage = definePage('/users', ({ route }) => {
  const q = signal(route.search.q);
  const sort = signal(route.search.sort);
  const users = computed(async (signal) => {
    const response = await send(`/api/users?q=${encodeURIComponent(q())}&sort=${sort()}`, { signal });
    return (await response.json()) as User[];
  });
  // The address follows the fields, and the page stays: navigate() to another query mounts it again
  effect(() => history.replaceState(history.state, '', href('/users', { q: q() || undefined, sort: sort() })));
  return html`
    <label for="q">Search</label>
    <input id="q" type="search" bind:value=${q} />
    <label for="sort">Sort by</label>
    <select id="sort" bind:value=${sort}>
      ${repeat(['name', 'id'], (name) => html`<option value=${name}>${name}</option>`, { key: (name) => name })}
    </select>
    ${when(
      users,
      html`
        <ul>
          ${repeat(
            users() ?? [],
            (user) => html`<li><a href=${href('/users/:id', { id: user.id })}>${user.name}</a></li>`,
            { key: 'id' },
          )}
        </ul>
      `,
      { loading: html`<p>Loading</p>`, failed: html`<p>${users.error()?.message}</p>` },
    )}
  `;
});

// definePage(pattern, load, setup): the page on screen stays until the load is done. null shows the notFound route,
// a throw the error route. A load may await many requests: Promise.all(ids.map((id) => …))
export const UserPage = definePage(
  '/users/:id',
  async ({ params }, signal) => {
    const response = await fetch(`${api}/api/users/${params.id}`, { signal });
    return response.status === 404 ? null : ((await response.json()) as User);
  },
  ({ data }) => {
    setMeta({ title: data.name });
    return html`<h1>${data.name}</h1>`; // plain values
  },
);
```

```ts
// app/todo.page.ts
import { computed, defineComponent, definePage, html, linked, when } from 'thane';
import { navigateBack } from 'thane/router';
import { TodoList } from './todo-list.component.js';
import { shown } from './todos.store.js';

export const HomePage = defineComponent(
  () => html`${TodoList({ heading: 'Todos', footer: html`<small>Tap</small>` })}`,
);

export const TodoPage = definePage('/todos/:id', ({ route }) => {
  const todo = computed(() => shown().find((todo) => String(todo.id) === route.params.id));
  const saved = computed(() => todo()?.title ?? '');
  // linked: holds its function's value until written, and again when saved changes
  const title = linked(() => saved());
  return html`
    ${when(todo(), (found) => html`<h1 class:done=${found.done}>${found.title}</h1>`, html`<p>Missing</p>`)}
    <input bind:value=${title} />
    <button @click=${navigateBack}>Back</button>
  `;
});
```

```ts
// app/shell.component.ts
import { css, defineComponent, definePage, html } from 'thane';
import { currentPath, href, isActive, navigate } from 'thane/router';

// An <a href> to a route navigates in the app; pages go into <router-outlet>
export const Shell = defineComponent(() => ({
  template: html`
    <nav>
      <a href="/" class:active=${isActive('/')}>Todos</a>
      <a href=${href('/todos/:id', { id: 1 })}>First</a>
      <button @click=${navigate('/todos/:id', { id: 1, page: 2 })}>Page 2</button>
      <small>${currentPath()}</small>
    </nav>
    <router-outlet></router-outlet>
  `,
  styles: css`
    :host {
      display: block; /* the component's own element */
    }
  `,
}));

export const NotFound = defineComponent(() => html`<p>404</p>`);
export const Failed = definePage('error', ({ route }) => html`<p>${String(route.error)}</p>`);
```

```ts
// main.ts
import { css, mount, registerGlobalStyles } from 'thane';
import { markActiveLinks, viewTransition } from 'thane/router';
import routes from './app/routes.js';
import { Shell } from './app/shell.component.js';

registerGlobalStyles(css`
  body {
    margin: 0;
  }
`);
markActiveLinks(); // aria-current="page"
// mount(App): no router; mount(routes): no shell. Options: target, props; with routes, transition, scrollRestoration
mount(Shell, { routes, transition: viewTransition });
```

The rest of the API:

- `AsyncComputed<T>`: `todos(): T | undefined`, `loading(): boolean`, `error(): Error | undefined`, `reload(): void`,
  `load(): Promise<T>` (rejects with what failed), `optimistic(next: T | ((now: T) => T), { key })`, `dispose()`.
  `Action`: `toggle(…): Promise<boolean>`, `pending(): boolean`, `error(): Error | undefined`.
- `route`, in a `load` too: `params` (decoded strings), `search`, `searchParams`, `path`, `hash`, `state`.
- `searchString(fallback?)`, `searchNumber(fallback?)`, `searchFlag()`, `searchOneOf(['name', 'id'], fallback?)`, or
  any `(raw: string | undefined) => T`.
- Head fields: `title` (without one, the site's `title` as it is), `description`, `image`, `canonical`, `robots`,
  `type`, `siteName`, `locale`, `jsonLd`. Tags of your own, in `customMeta`: `metaName()`, `metaProperty()`, `linkTag()`.
- `mount()` returns a `MountHandle`, which `unmount(handle)` destroys. A setup gets a `ComponentContext` (`props`,
  `root`, the host element) or a `PageContext` (`route`, `root`; `LoadedPageContext` adds `data`). Types: `Component`, `Ref`, `RoutePaths`.

How it behaves, which Thane's own tests cover in three browsers (test what the app adds):

- **Loading.** An async computed runs when something first reads it. One in a module loads once and is kept for every
  page; one in a setup ends with its component, and a page's `load` runs at every visit. One that needs another waits for it:
  `const [a, b] = await Promise.all([first.load(), second.load()])`.
- **Routes.** A new path or query loads and mounts its page again; a new hash does not. A page starts at its top or at
  the address's `#id`; back and forward restore the scroll. The shell shows before a page has loaded: a
  `min-height` on `main` keeps the footer still. A path starts with a fixed part: `/:slug` alone is refused.
- **Styles.** A component renders in an element of its own, `<todo-list>`, inline until its `:host` has a `display`.
  A parent's CSS addresses it as `todo-list`. Its rules reach the components
  inside it, so the shell's reach every page: write those as `nav > a`, or with a class no page has. The document's are `registerGlobalStyles(tokens, base)`, each a `css` text or an imported `.css` file.
- **A component that mounts itself** has its type written out: `const Tree: Component<{ nodes: Node[] }> =
  defineComponent<{ nodes: Node[] }>(…)`.

## Start, run, build, publish

`bunx thane init my-app` writes a project, and `bun install` installs it. With npm alone, or beside files that exist,
`npm install --save-dev thane bun@1.5.0` (the Bun this Thane needs) and write these:

```text
package.json   "type": "module", and the scripts below
tsconfig.json  { "extends": "thane/tsconfig.json" }
.gitignore     node_modules, dist, .thane
index.html     the page: lang, viewport, title, description, icon, an empty <body>. The build adds the script
src/main.ts    the entry; the app is in src/app/
public/        copied to the site's root: public/favicon.svg is /favicon.svg
```

```json
{
  "dev": "thane dev",
  "build": "thane build --prod",
  "serve": "thane serve --prod",
  "check": "thane check"
}
```

- `thane dev` serves a development build on port 4200 (`--port 3000`) and updates the open pages as files change.
- `thane build --prod` writes `dist/`: `index.html` and scripts. `console.*` calls are
  taken out.
- `thane serve --prod` builds that and serves it: hashed scripts as immutable, the rest as `no-cache`, an unknown path as
  `index.html`. As `npm start`: `THANE_API_URL=$API_URL thane serve --prod --port $PORT`.
- `thane --help` lists the options. `thane.config.json` takes them too: `{ "port": 3000 }`.

**An app needs no server of its own.** `dist/` is files: put it on any static host, with `index.html` as the answer for a
path without a file. The pages load their data in the browser, from many addresses too. `thane build --prod --prerender`
also writes what each page shows into its HTML. Write a server only for an API of your own, a
secret key or a real 404 status:

```js
// server.js, run by: bun server.js
const files = new Set([...new Bun.Glob('**/*').scanSync('dist')].map((file) => `/${file.replaceAll('\\', '/')}`));
const send = (file, cache = 'no-cache', status = 200) =>
  new Response(Bun.file(`dist${file}`), { status, headers: { 'Cache-Control': cache } });

Bun.serve({
  port: Number(process.env.PORT ?? 3000),
  fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/api/')) return Response.json({ error: 'Your API is here' }, { status: 501 });
    if (/-\w{8}\.js$/.test(pathname) && files.has(pathname)) return send(pathname, 'max-age=31536000, immutable');
    // Each route has its page: /users/index.html
    const page = `${pathname.replace(/\/$/, '')}/index.html`;
    for (const file of [pathname, page]) if (files.has(file)) return send(file);
    // A page is opened, or a file is missing
    return send('/index.html', 'no-cache', request.headers.get('Accept')?.includes('text/html') ? 200 : 404);
  },
});
```

An address known only when the server starts: `<meta name="api" content="">` in `index.html`, which the server fills in
(Bun's `HTMLRewriter`) and the app reads.

## `thane check`

`thane check` (`bun run check`) prints build and type errors, each with a `fix:` line that says what to write. Work is
done at `Check passed.` What it refuses most:

- THANE006 another framework's name (`className`, `onClick`, `key`, `ref`, `:src`, `v-if`): `class`, `@click`, `{ key: 'id' }`, `${input}`, `src`, `when()`.
- THANE007 a `repeat()` row that is not one element: one root; filter the array to leave rows out.
- THANE009 a repeated attribute, `<div />`, `<Badge />`, or markup the browser moves (a `<div>` in a `<p>`, `<textarea>${…}</textarea>`): `<div></div>`, `${Badge({ … })}`, `<textarea value=${…}>`.
- THANE010 a `repeat()` row or options held elsewhere, or `({ title }) =>`: in the call, `(todo) =>`.
- THANE014 a `when()` branch that is no template, or a template around a lone `when()`: `` when(c, html`…`) ``.
- THANE015 `@keyDown`, an unknown modifier, or `.passive.prevent`: `@keydown`; the modifiers above.
- THANE016 a `${…}` alone in a tag that is no `ref()`, or a ref in a row: `name=${…}`; `e.target`.
- THANE017 `bind:text`, `bind:checked` on a radio, a bare `class:name`, or one beside `class=${…}`: `bind:value`; `checked=${size() === 's'} @change=${size('s')}`; `class:name=${…}`.
- THANE400 `export default defineComponent(…)`: `export const Name = defineComponent(…)`.
- THANE403 a template in a `let`, or as a value (`${panel()}`): `const`; `when()`, a component.
- THANE404 `` c ? html`…` : html`…` ``, `` c && html`…` `` or `` items.map(() => html`…`) ``: `when(c, A, B)`, `when(c, A)`, `repeat(items, (item) => A)`.
- THANE409 `export { Local as Name }`: export where declared.
- THANE412 two `return`s in a setup: one, with `when()`.
- THANE413 `import { html as h }`: thane's own names.
- THANE414 a signal without its call (`${count}`, `!open`, `@click=${open}`): `${count()}`, `!open()`, `@click=${open(true)}`.
- THANE417 a setup variable, `signal()` or `effect()` copying a signal or prop, or a `let` as state: read it where used, a `computed()`, or `linked(() => count())`; `signal()`.
- THANE418 a `computed()` or `linked()` that writes a signal: its own `computed()`, or a handler's write.
- THANE419 a write to a `computed()` or a `ReadonlySignal`: write the signal it reads.
- THANE420 an async computed shown without its failure: a `failed` template, and `todos.error()` when it reloads.
- THANE421 an action whose `error()` nothing reads, or a `catch` around its call: show `toggle.error()`; `if (await toggle(todo))`.
- THANE422 `count(n + 1)` after an `await`, `n` read before it: `count(count() + 1)`.
- THANE423 a signal written in `.then()` or after an `await` outside an `action()`: load in `computed(async …)`, save in `action()`.
- THANE424 a `fetch()` in an async computed or a page's load without its `signal`: `fetch(url, { signal })`.
- THANE425 `todos.optimistic()` outside an action: in the function given to `action()`.
- THANE427 `todos()` in another async computed: `await todos.load()`.
- THANE428 a cleanup returned from an `effect()` or `onMount`: `onCleanup(fn)` in it.
- THANE430 `todos.optimistic([...todos(), todo])`: `todos.optimistic((rows) => [...rows, todo])`.
- THANE433 `{name}`, `{{ name }}` or markup in a string: `${name()}`, `` html`…` ``.
- THANE434 `items().push(item)` or `todo.done = true`: `items([...items(), item])`, `{ ...todo, done: true }`.
- THANE435 `count(count() + 1)` in an `effect()`: `untrack()` the read.
- THANE436 a load in an action: `computed(async …)`.

A `TS1360` naming a `Thane…` type: a `${…}` holding an object, promise, function or another event's handler.
