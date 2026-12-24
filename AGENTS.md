# Thane

Thane is a TypeScript UI framework: signals for state, and `html` templates compiled into DOM updates. Nothing re-renders: a component's setup runs once. No JSX, hooks or classes. Run `thane check` after every change.

The examples are one app. Another form is likely an error.

**Never load in an action:** a `signal()` that an action fills, called from `onMount` or a setup, is an error. Load in
`computed(async …)`: `todos.reload()` loads again, `todos.optimistic(…, { key })` shows a change until saved; a form
edits `linked(() => todo()?.title ?? '')`.

```ts
// app/todos.store.ts
import { action, computed, effect, signal, untrack } from 'thane';

export type Todo = { id: number; title: string; done: boolean };

const send = async (url: string, init: RequestInit) => {
  const response = await fetch(url, init);
  if (!response.ok) throw new Error(response.statusText);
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
// todos.optimistic(…) shows the user's choice over what todos loaded until the save throws, or returns and
// todos has loaded again (it reloads todos). The key names what the choice sets: its latest choice shows,
// whichever save answers first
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

// `export const Name` gives the selector (todo-list). Props are the generic; a Fragment prop is a slot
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
- `@event=${…}` takes a handler (`${save}`, `${(e) => …}`) or an expression that runs on the event (`${draft('')}`).
  `e.currentTarget` is typed; in a row, cast `e.target`. Modifiers chain (`@keydown.enter.prevent`): `.prevent`,
  `.stop`, `.self`, `.once`, `.passive`, `.capture`, and the keys `.enter`, `.tab`, `.delete`, `.esc`, `.escape`,
  `.space`, `.up`, `.down`, `.left`, `.right`.
- A `repeat()` row is one element or one child component call; `key` is a property's name or `(item) => id`. A
  child given the row's item is mounted again for a new item object: keep a row's state in the list's component
  or a store.
- In `` when(value, (v) => html`…`) `` `v` is the value while truthy (not `0`, `''`); given `todos` itself, what
  it loaded. A hidden branch's components are destroyed.
- `when(todos, ready, { loading, failed })` keeps `ready` while `todos` loads again, and when a reload fails
  (show `todos.error()` too). `failed` is for a first load, or one after a signal changed. Loading on every
  run, and `failed` for every failure: `` when(todos.loading(), html`…`, when(todos, ready, { failed })) ``.

```ts
// app/routes.ts
import { defineRoutes, searchNumber } from 'thane/router';
import { NotFound } from './shell.component.js';
import { todos } from './todos.store.js';

export default defineRoutes({
  '/': { component: () => import('./todo.page.js').then((m) => m.HomePage), meta: { title: 'Todos' } },
  '/todos/:id': {
    component: () => import('./todo.page.js').then((m) => m.TodoPage),
    meta: (route) => ({ title: `Todo ${route.params.id}` }),
    search: { page: searchNumber(1) }, // ?page=2 is route.search.page; also searchString, searchFlag, searchOneOf
    canEnter: async () => (await todos.load()).length > 0 || '/', // true, false or a path
  },
  '/all': { redirectTo: '/' },
  notFound: { component: NotFound },
});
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
markActiveLinks(); // aria-current="page"
// mount(App): no router; mount(routes): no shell. Options: target, props; with routes, transition, scrollRestoration
mount(Shell, { routes, transition: viewTransition });
```

`mount()` returns a `MountHandle`, which `unmount(handle)` destroys. A setup gets a
`ComponentContext` (`props`, `root`) or a `PageContext` (`route`, `root`); `root` is the host element. Other types:
`Ref`, `AsyncComputed`, `Action`, `RoutePaths`, `Component`. `thane/router` also has `setMeta()`,
`metaName()`, `metaProperty()` and `linkTag()`.

## `thane check`

`thane check` (`bun run check`) prints build and type errors. Work is done at `Check passed.` Do what a code's `fix:` line says:

- THANE006 another framework's name (`className`, `onClick`, `key`, `ref`, `:src`, `v-if`): `class`, `@click`, `{ key: 'id' }`, `${input}`, `src`, `when()`.
- THANE007 a `repeat()` row that is not one element: one root; filter the array to leave rows out.
- THANE009 a repeated attribute, `<div />`, `<Badge />`, or markup the browser moves (a `<div>` in a `<p>`, `<textarea>${…}</textarea>`): `<div></div>`, `${Badge({ … })}`, `<textarea value=${…}>`.
- THANE010 a `repeat()` row or options held elsewhere: in the call.
- THANE011 `empty` with two roots or `${…}`: one static element.
- THANE012 a compiler name (`_subs`): rename.
- THANE013 two components with one selector: rename one.
- THANE014 a `when()` branch that is missing, no template or `` () => html`…` ``, or a template around a lone `when()`: `` when(c, html`…`) ``.
- THANE015 `@keyDown`, an unknown modifier, or `.passive.prevent`: `@keydown`; the modifiers above.
- THANE016 a `${…}` alone in a tag that is no `ref()`, or a ref in a row: `name=${…}`; `e.target`.
- THANE017 `bind:text`, `bind:checked` on a radio, a bare `class:name`, or one beside `class=${…}`: `bind:value`; `checked=${size() === 's'} @change=${size('s')}`; `class:name=${…}`.
- THANE018 `found?.()` or `found && found()` in a binding: `` when(found, (s) => html`${s()}`) ``.
- THANE200 no `tsconfig.json`: one extending `thane/tsconfig.json`.
- THANE202 a compiler bug: report it.
- THANE203 a source outside `tsconfig.json`: add it to `include`.
- THANE400 `export default defineComponent(…)`: `export const Name = defineComponent(…)`.
- THANE403 a template in a `let`, or as a value (`${panel()}`): `const`; `when()`, a component.
- THANE404 `` c ? html`…` : html`…` ``, `` c && html`…` `` or `` items.map(() => html`…`) ``: `when(c, A, B)`, `when(c, A)`, `repeat(items, (item) => A)`.
- THANE405 `` const t = c ? html`…` : html`…` ``: `when()` in one template.
- THANE408 a component in a `let`, property or call: `const`.
- THANE409 `export { Local as Name }`, `export default Name`: export where declared.
- THANE411 two `mount()`s on one target: a `target` each.
- THANE412 two `return`s in a setup: one, with `when()`.
- THANE413 `import { html as h }` or `import * as thane`: thane's own names.
- THANE414 a signal without its call (`${count}`, `!open`, `@click=${open}`): `${count()}`, `!open()`, `@click=${open(true)}`.
- THANE415 an unknown setup key: `template`, `styles`, `onMount`, `onDestroy`.
- THANE417 a setup variable, `signal()` or `effect()` copying a signal or prop, or a `let` as state: read it where used, a `computed()`, or `linked(() => count())`; `signal()`.
- THANE418 a `computed()` or `linked()` that writes a signal: its own `computed()`, or a handler's write.
- THANE419 a write to a `computed()` or a `ReadonlySignal`: write the signal it reads.
- THANE420 an async computed shown without its failure: a `failed` template, and `todos.error()` when it reloads.
- THANE421 an action whose `error()` nothing reads, or a `catch` around its call: show `toggle.error()`; `if (await toggle(todo))`.
- THANE422 `count(n + 1)` after an `await`, `n` read before it: `count(count() + 1)`.
- THANE423 a signal written in `.then()` or after an `await` outside an `action()`: load in `computed(async …)`, save in `action()`.
- THANE424 a `fetch()` in an async computed without its `signal`: `fetch(url, { signal })`.
- THANE425 `todos.optimistic()` outside an action: in the function given to `action()`.
- THANE426 `for await` or a generator in an async computed: a `signal()` an `effect()` writes.
- THANE427 `todos()` in another async computed: `await todos.load()`.
- THANE428 a cleanup returned from an `effect()` or `onMount`: `onCleanup(fn)` in it.
- THANE429 a named async function in `computed()`: `computed(async (signal) => …)`.
- THANE430 `todos.optimistic([...todos(), todo])`: `todos.optimistic((rows) => [...rows, todo])`.
- THANE431 a `computed()` that reads a `const` declared after it: declare that first.
- THANE432 a `signal()`, `computed()` or `effect()` made in a `computed()`: in the setup.
- THANE433 `{name}`, `{{ name }}` or markup in a string: `${name()}`, `` html`…` ``.
- THANE434 `items().push(item)` or `todo.done = true`: `items([...items(), item])`, `{ ...todo, done: true }`.
- THANE435 `count(count() + 1)` in an `effect()`: `untrack()` the read.
- THANE436 a load in an action: `computed(async …)`.

A `TS1360` naming a `Thane…` type: a `${…}` holding an object, promise, function or another event's handler.
