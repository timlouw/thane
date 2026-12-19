# Thane

Thane is a TypeScript UI framework compiled at build time: signals for state, and `html` templates that the compiler
turns into DOM updates. Nothing re-renders: a component's setup runs once. Write what this page shows, and run
`thane check` after every change.

The examples are one app, in every form the compiler accepts: another form is most likely a build error.

```ts
// app/todos.store.ts
// A store is a module that exports signals
import { action, batch, computed, effect, signal, untrack, type ReadonlySignal, type Signal } from 'thane';

export type Todo = { id: number; title: string; done: Signal<boolean> };

const list = signal<Todo[]>([]); // list() reads, list(next) writes, and notifies when the value differs (Object.is)
export const todos: ReadonlySignal<Todo[]> = list; // read anywhere, written only here
export const openOnly = signal(false);
// computed: follows the signals it reads
export const shown = computed(() => todos().filter((todo) => !openOnly() || !todo.done()));
export const left = computed(() => todos().filter((todo) => !todo.done()).length);
// An async computed loads its value: tip() is undefined until then; tip.loading(), tip.error() (an Error),
// tip.reload(), await tip.load(). Reads are followed across each await; when(tip, …) shows each state
export const tip = computed(async (signal) => {
  const response = await fetch(`/api/tip?left=${left()}`, { signal }); // aborted when a newer run starts
  return (await response.json()) as string;
});
// An action saves a change. A call never rejects: rate.pending() while one runs, rate.error() until the next
// call. Keep loaded data in its async computed, not a copy in a signal: tip.optimistic(…) shows the user's
// choice until the save throws, or returns and tip has reloaded (it reloads tip). With a key,
// cart.optimistic((rows) => …, { key: id }), each row keeps its latest choice whichever save ends first
export const rate = action(async (stars: number) => {
  tip.optimistic((shown) => `${shown} ★`);
  await fetch(`/api/rate/${stars}`, { method: 'POST' });
});

let nextId = 1;
export const add = (title: string) => list([...list(), { id: nextId++, title, done: signal(false) }]);
export const clearDone = () =>
  batch(() => {
    // subscribers are notified once
    list(list().filter((todo) => !todo.done()));
    openOnly(false);
  });

// effect: runs now and when a signal it read changes; untrack() reads without following
effect(() => localStorage.setItem('todos', `${left()} left of ${untrack(() => todos().length)}`));
```

```ts
// app/todo-list.component.ts
import { defineComponent, html, onCleanup, ref, repeat, signal, when, type Fragment, type ReadonlySignal } from 'thane';
import { add, clearDone, left, openOnly, rate, shown, tip } from './todos.store.js';
import styles from './todo-list.component.css'; // or styles: css`…`; both are scoped

// A signal prop is typed Signal or ReadonlySignal
const Badge = defineComponent<{ count: ReadonlySignal<number> }>(({ props }) => html`<b>${props.count()}</b>`);

// `export const Name` gives the selector (todo-list). Props are the generic; a Fragment prop is a slot
export const TodoList = defineComponent<{ heading: string; footer?: Fragment }>(({ props }) => {
  const draft = signal('');
  const input = ref<HTMLInputElement>();
  const save = () => {
    if (draft().trim()) add(draft().trim());
    draft('');
  };
  const empty = html`<li class="empty">None</li>`; // a fragment: a const (exportable), placed as ${empty}

  // One return: a template, or this object
  return {
    template: html`
      <h1 title="${props.heading}: ${left()} left">${props.heading} ${Badge({ count: left })}</h1>
      <form @submit.prevent=${save}>
        <input ${input} bind:value=${draft} @keydown.esc=${draft('')} />
        <button disabled=${draft().trim() === ''}>Add</button>
        <label><input type="checkbox" bind:checked=${openOnly} /> Open</label>
      </form>
      <ul>
        ${repeat(
          shown(),
          (todo, index) => html`
            <li class:done=${todo.done()} style="opacity: ${todo.done() ? 0.5 : 1}" @click=${todo.done(!todo.done())}>
              ${index + 1}. ${todo.title}
            </li>
          `,
          { key: 'id', empty },
        )}
      </ul>
      ${when(left() === 0, html`<p>All done</p>`, html`<p>${left()} left</p>`)}
      <button @click=${clearDone}>Clear done</button>
      ${when(tip, (text) => html`<p class:busy=${tip.loading()} @click=${rate(5)}>${text}</p>`, {
        loading: html`<p>Loading</p>`,
        failed: html`<p>${tip.error()?.message} <button @click=${tip.reload()}>Retry</button></p>`,
      })}
      ${when(rate.error(), (error) => html`<p>Unsaved: ${error.message}</p>`)}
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
- `name=${…}` binds an attribute (`null` or `undefined` leaves it out), `class:name=${condition}` toggles a class,
  and `bind:value` takes a `Signal<string>` itself, `bind:checked` a `Signal<boolean>`.
- `@event=${…}` takes a handler (`${save}`, `${(e) => …}`) or an expression that runs on the event (`${draft('')}`).
  `e.currentTarget` is the typed element; in a row, cast `e.target`. Modifiers chain (`@keydown.enter.prevent`):
  `.prevent`, `.stop`, `.self`, `.once`, `.passive`, `.capture`, and the keys `.enter`, `.tab`, `.delete`, `.esc`,
  `.escape`, `.space`, `.up`, `.down`, `.left`, `.right`.
- A `repeat()` row is one element or one child component call; `key` is a property's name or `(item) => id`. A
  child given the row's item is mounted again for a new item object: keep a row's state in the list's component
  or a store.
- In `` when(value, (v) => html`…`) `` `v` is the value while truthy (not `0`, `''`); given `tip` itself, what it
  loaded. A hidden branch's components are destroyed.
- `when(tip, ready, { loading, failed })` keeps `ready` on screen while `tip` reloads; a failed reload shows
  `failed` instead. Loading on every run: `` when(tip.loading(), html`…`, when(tip, ready, { failed })) ``. To keep
  `ready` then: `` when(tip(), ready, when(tip.error(), failed, html`…`)) ``.

```ts
// app/routes.ts
import { defineRoutes, searchNumber } from 'thane/router';
import { NotFound } from './shell.component.js';
import { todos } from './todos.store.js';

// Types navigate(), href(), isActive()
export default defineRoutes({
  '/': { component: () => import('./todo.page.js').then((m) => m.HomePage), meta: { title: 'Todos' } },
  '/todos/:id': {
    component: () => import('./todo.page.js').then((m) => m.TodoPage),
    meta: (route) => ({ title: `Todo ${route.params.id}` }),
    search: { page: searchNumber(1) }, // ?page=2 is route.search.page; also searchString, searchFlag, searchOneOf
    canEnter: () => todos().length > 0 || '/', // true, false or a path
  },
  '/all': { redirectTo: '/' },
  notFound: { component: NotFound }, // `error` is optional
});
```

```ts
// app/todo.page.ts
import { computed, defineComponent, definePage, html, linked, when } from 'thane';
import { navigateBack } from 'thane/router';
import { TodoList } from './todo-list.component.js';
import { todos } from './todos.store.js';

export const HomePage = defineComponent(
  () => html`${TodoList({ heading: 'Todos', footer: html`<small>Click to finish</small>` })}`,
);

// route is typed from the page's pattern
export const TodoPage = definePage('/todos/:id', ({ route }) => {
  const todo = computed(() => todos().find((todo) => String(todo.id) === route.params.id));
  // linked: holds its function's value until written, and again when todo changes
  const title = linked(() => todo()?.title ?? '');
  return html`
    ${when(todo(), (found) => html`<h1 class:done=${found.done()}>${found.title}</h1>`, html`<p>Missing</p>`)}
    <input bind:value=${title} />
    <button @click=${navigateBack}>Back</button>
  `;
});
```

```ts
// app/shell.component.ts
import { css, defineComponent, html } from 'thane';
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
markActiveLinks(); // aria-current="page" on current links
// mount(App): no router; mount(routes): no shell. Options: target, props; with routes, transition, scrollRestoration
mount(Shell, { routes, transition: viewTransition });
```

`mount()` returns a `MountHandle` (`root`, `destroy()`); `unmount(handle)` destroys it. A setup gets a
`ComponentContext` (`props`, `root`) or a `PageContext` (`route`, `root`); `root` is the host element. Other types:
`Ref`, `AsyncComputed`, `Action`, `RoutePaths`, `Component`. `thane/router` also has `setMeta()` (a head from loaded
data), `metaName()`, `metaProperty()` and `linkTag()`.

## `thane check`

`thane check` (`bun run check` after `thane init`) prints what a build would, type errors included, and builds
nothing. Work is done when it ends with `Check passed.` Do what a code's `fix:` line says. Each code and its fix:

- THANE006 `:src=${…}`, `.value=${…}`, `?disabled=${…}`, `className`: no prefix, `src=${…}`; `class`.
- THANE007 a `repeat()` row that is not one element: one root; filter the array to leave rows out.
- THANE009 an attribute written twice, `<div />`, `<Badge />`, or markup the browser's parser moves or drops (a `<div>` in a `<table>`, `<textarea>${…}</textarea>`): valid HTML; `<div></div>`, `${Badge({ … })}`, `<textarea value=${…}>`.
- THANE010 a `repeat()` row or options not written in the call: write both there.
- THANE011 `empty` with a `${…}` or two roots: one static element.
- THANE012 a variable named like the compiler's own (`_subs`, `_b3`): rename it.
- THANE013 two components with one selector: rename one.
- THANE014 a `when()` branch that is missing or no template, or a template around a lone `when()`: `` when(c, html`…`) ``.
- THANE015 an unknown event modifier, or `.passive` with `.prevent`: the modifiers above.
- THANE016 a `${…}` alone in a tag that is no `ref()`, or a ref in a row: `name=${…}`; in a row, `e.target`.
- THANE017 `bind:text`, or `class:name` without a condition: `bind:value`, `bind:checked`, `class:name=${…}`.
- THANE018 `found?.()` or `found && found()` in a binding: `` when(found, (s) => html`${s()}`) ``.
- THANE200 no `tsconfig.json`: one that extends `thane/tsconfig.json`.
- THANE202 a bug in the compiler: report it.
- THANE203 a source `tsconfig.json` leaves out: add its folder to `include`.
- THANE400 `export default defineComponent(…)`: `export const Name = defineComponent(…)`.
- THANE403 a template in a `let` or `var`: `const`.
- THANE404 `` c ? html`…` : html`…` ``, `` c && html`…` `` or `` items.map(() => html`…`) ``: `when(c, A, B)`, `when(c, A)`, `repeat(items, (item) => A)`.
- THANE405 `` const t = c ? html`…` : html`…` ``: one template with `when()`.
- THANE408 a component in a `let` or `var`: `const`.
- THANE409 `export { Local as Name }`, `export default Name`: export it where declared.
- THANE411 two `mount()` calls on one target: a `target` each.
- THANE412 a setup with two `return`s: one, with `when()` in the template.
- THANE413 `import { html as h }` or `import * as thane`: thane's own names.
- THANE414 a signal without its call (`${count}`, `@click=${open}`): `${count()}`, `@click=${open(true)}`.
- THANE415 an unknown key in the setup's object: `template`, `styles`, `onMount`, `onDestroy`.
- THANE417 a setup variable, `signal()` or `effect()` copying a signal or prop: read it in the template, a `computed()`, or `linked(() => count())`.
- THANE418 a `computed()` or `linked()` that writes a signal: its own `computed()`, or a handler's write.
- THANE419 a write to a `computed()` or a `ReadonlySignal`: write the signal it reads.
- THANE420 an async computed shown without its failure: a `failed` template, or `tip.error()`.
- THANE421 an action whose `error()` nothing reads: show `rate.error()`, or `catch` in the action.
- THANE422 `count(n + 1)` after an `await`, `n` read before it: `count(count() + 1)`.
- THANE423 a signal written in `.then()` or after an `await`: load in `computed(async …)`; `action()` only saves.
- THANE424 a `fetch()` in an async computed without its `signal`: `fetch(url, { signal })`.
- THANE425 `tip.optimistic()` outside an action: in the function given to `action()`.
- THANE426 `for await` or a generator in an async computed: a `signal()` an `effect()` writes.
- THANE427 `tip()` in another async computed: `await tip.load()`.
- THANE428 a cleanup returned from an `effect()`: `onCleanup(fn)` in it.
- THANE429 an async function given to `computed()` by name: `computed(async (signal) => …)`.
- THANE430 `tip.optimistic(tip() + 1)`: `tip.optimistic((shown) => shown + 1)`.
- THANE431 a `computed()` that reads a `const` declared after it: declare that one first.
- THANE432 a `signal()`, `computed()` or `effect()` made in a `computed()`: make it in the setup.

A `TS1360` naming `ThaneContent`, `ThaneAttribute`, `ThaneBind` or `ThaneEventListener` is a `${…}` holding what its
position does not take: an object, a promise, a function, a handler for another event.

## Not React, Solid or Lit

No JSX, hooks, classes, decorators or shadow DOM. `class`, not `className`; `@click`, not `onClick`. A signal is one
function, not a pair.
