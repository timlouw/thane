# Components

Components are the building blocks of a Thane application. Each component is a setup function that returns its
template, or an object with the template, styles and lifecycle hooks. The compiler transforms them into optimized DOM
operations at build time.

## Defining a Component

Use `defineComponent()` to create a component. A setup with nothing but its template returns the template:

```typescript
import { defineComponent, html } from 'thane';

export const MyButton = defineComponent(() => html`<button>Click me</button>`);
```

One with styles or lifecycle hooks returns an object:

```typescript
export const MyButton = defineComponent(() => ({
  template: html`<button>Click me</button>`,
  styles: css`button { padding: 1rem; }`,
  onMount: () => console.log('mounted'),
}));
```

The compiler derives a component's selector from the name the component is declared under: `MyButton` → `my-button`. The selector is the name of its host element.

The host element a parent's template gets for a child is `<my-button>`. Its class, `_my-button` (a short name in a production build), is what the component's styles are scoped by, and is Thane's own: a class your template writes, `class="my-button"` included, is another one. A host is never one of the browser's own elements: a component declared as `Dialog`, `Link`, `Input` or `Header` is mounted in `<dialog->`, `<link->`, `<input->` or `<header->`, the selector with a hyphen after it. The browser's `<dialog>` would hide the component until it is opened, its `<input>` shows nothing that is put inside it, and its `<header>` is a landmark of the page. A host is an inline element, as any element the browser does not know is; `:host { display: block; }` in the component's styles makes it a block.

The name is the only place a selector comes from. `defineComponent` takes no selector of its own: a string before
the setup is a build error (THANE409), and the way to another selector is another name (`CustomButton` →
`custom-button`).


## Props

Components accept typed props via the generic parameter:

```typescript
import { defineComponent, html } from 'thane';

type GreeterProps = {
  name: string;
};

export const Greeter = defineComponent<GreeterProps>(({ props }) => html`<h1>Hello, ${props.name}!</h1>`);
```

Props are passed when embedding a child component in a parent's template:

```typescript
${Greeter({ name: 'World' })}
```

### Props That Read a Signal

Hand a child what it shows as a plain expression. When the expression reads a signal, the child follows the signal:

```typescript
import { defineComponent, html } from 'thane';

type CounterDisplayProps = {
  count: number;
  size: string;
};

export const CounterDisplay = defineComponent<CounterDisplayProps>(
  ({ props }) => html`<span class=${props.size}>Count: ${props.count}</span>`,
);
```

Parent component:

```typescript
import { defineComponent, signal, html } from 'thane';
import { CounterDisplay } from './counter-display.js';

export const Parent = defineComponent(() => {
  const count = signal(0);
  return html`
    <button @click=${count(count() + 1)}>Increment</button>
    ${CounterDisplay({ count: count(), size: count() > 5 ? 'big' : 'small' })}
  `;
});
```

The child's props are plain values (`count: number`), and it reads them as such (`${props.count}`). Each click
updates the count the child shows, and its class once the count passes 5. Everything in the child that reads the
prop follows it: a binding (`${props.count}`, `class=${props.size}`, `class:big=${props.count > 5}`), a condition
(`when(props.count > 0, …)`), the source of a list (`repeat(props.items, …)`), a function of the component that reads
it, and a `computed()`, a `linked()` or an `effect()` of its setup. A prop the child hands on to a child of its own
(`Badge({ label: props.size })`) is followed there too.

The compiler passes a prop whose value reads a signal as a getter, so the child reads the value as it is now, and
hands the child the signals to follow. A value that calls a function of another file (`label: formatPrice(price())`)
is followed as it runs ([Functions of Another File](templates.md#functions-of-another-file)). Passed as written: a
value that reads no signal, and a function (`onPick: () => pick(id())` reads `id` when it runs).

A setup that reads a prop into a variable keeps the value the prop had then, as it would a signal's: after
`const first = props.count`, `first` does not change. Taking the props apart is the same read, in the setup
(`const { count } = props`) or in its parameter (`({ props: { count } })`). A template that shows such a variable
fails the build ([THANE417](lint-rules.md#thane417)): read the prop where it is shown (`${props.count}`), or in
a `computed()`. A signal or a function prop is handed over as it is, so `const { onPick } = props` is fine.

A value that starts from a prop and is then written, such as what is typed in a field, is a linked signal:
`const draft = linked(() => props.name)` holds what is typed, and the prop's value again when a signal the prop
reads changes ([Linked Signals](signals.md#linked-signals)).

Props that are spread (`Card({ ...options() })`), and props that are not written out as an object
(`Card(optionsFor(user()))`), cannot be followed one by one. When a signal they read changes, the child is given its
props again, and is mounted again if one of them comes out as another value. Write the props out to keep the
child's state.

### Signal Props

Pass a signal itself where the child writes it, or hands it to something that takes a signal:

```typescript
import { defineComponent, html } from 'thane';
import type { Signal } from 'thane';

export const Stepper = defineComponent<{ count: Signal<number> }>(
  ({ props }) => html`<button @click=${props.count(props.count() + 1)}>Count: ${props.count()}</button>`,
);
```

The parent passes `Stepper({ count })`, without the call. A zero-argument call on a prop in a template,
`props.count()`, is compiled as a signal read. A prop typed as a function is a function of the parent, with
arguments or without (`props.format(price())`, `props.label()` where `label: () => string`): the binding follows the
signals read as the call runs ([Functions of Another File](templates.md#functions-of-another-file)). Type a prop the
template calls as what it is: one typed `any` is read as a signal when it is called without arguments. A child that
reads a signal prop and does not write it takes a `ReadonlySignal`, which a `computed()` is too.

### Slots

A prop typed `Fragment` is a slot: the parent passes markup, and the child places it. The parent writes the
template as the prop's value; the child reads the prop where the markup goes:

```typescript
import { defineComponent, html, type Fragment } from 'thane';

interface PanelProps {
  title: string;
  body: Fragment;
  footer?: Fragment;
}

export const Panel = defineComponent<PanelProps>(
  ({ props }) => html`
    <section>
      <h3>${props.title}</h3>
      ${props.body}
      <footer>${props.footer}</footer>
    </section>
  `,
);
```

```typescript
export const Cart = defineComponent(() => {
  const count = signal(0);
  return html`
    ${Panel({
      title: 'Cart',
      body: html`<p>${count()} items</p>
        <button @click=${count(count() + 1)}>Add</button>`,
    })}
  `;
});
```

The template is compiled in the parent, where it is written: its bindings read the parent's signals and its handlers
are the parent's, and it goes when the child goes. A component has as many slots as it has `Fragment` props; one the
parent leaves out (`footer` here) renders nothing. A slot can be a `const` of the parent's (`Panel({ title, body })`)
or a fragment another module exports. The compiler reads which props are slots from the child's props type as
written in its file (a type literal, or an interface or type alias of that file); a child reads a slot as
`${props.body}`, also as a `when()` branch.

## Component Context

The setup function receives a `ComponentContext` object:

```typescript
export const MyComponent = defineComponent<MyProps>((ctx) => {
  ctx.root; // HTMLElement — the host element
  ctx.props; // Readonly<MyProps> — component props

  return html`...`;
});
```

| Property | Type           | Description                                     |
| :------- | :------------- | :---------------------------------------------- |
| `root`   | `HTMLElement`  | The host DOM element the component renders into |
| `props`  | `Readonly<P>`  | Props passed by the parent                      |

A component has no route. The page a route shows is defined with `definePage()`, and its setup receives `root`
and `route` ([Pages](routing.md#pages)); what a component under it needs of the route, the page passes as props.

To reach an element of the template, give it a ref rather than querying `root`
([Element Refs](templates.md#element-refs)).

## Lifecycle Hooks

Components support two lifecycle hooks:

```typescript
export const Timer = defineComponent(() => {
  const elapsed = signal(0);
  let intervalId: number;

  return {
    template: html`<p>Elapsed: ${elapsed()}s</p>`,

    onMount: () => {
      intervalId = setInterval(() => elapsed(elapsed() + 1), 1000);
    },

    onDestroy: () => {
      clearInterval(intervalId);
    },
  };
});
```

| Hook        | When it fires                                                     | Use case                                            |
| :---------- | :---------------------------------------------------------------- | :-------------------------------------------------- |
| `onMount`   | After the template is in the DOM and all bindings are initialized | Start intervals, focus an element, attach listeners |
| `onDestroy` | When the component is removed from the DOM                        | Clean up intervals, remove listeners                |

When a component mounts, the `onMount` of each component in its template runs before its own. In a `repeat()` row
a component's `onMount` runs once the row is in the document, where an element can be measured and focused, also
when a list that was empty creates all its rows at once.

Data that a component loads is not requested in `onMount`: it is an async computed created in the setup, which
loads when the template reads it and is aborted with the component ([Async Data](async.md)).

**Important:** `onDestroy` fires when:

- `mount().destroy()` is called
- A `when()` hides the component
- The `repeat()` row that holds it is removed, or the list itself goes away with its branch or component
- The router navigates away from the route containing the component
- A parent component is destroyed (destruction propagates to children)

### `onCleanup`

`onCleanup(fn)`, called in the setup or in `onMount`, runs `fn` when the component is destroyed. It keeps what is set up
and what undoes it together, which `onMount` and `onDestroy` pull apart:

```typescript
import { defineComponent, html, onCleanup } from 'thane';

export const Shell = defineComponent(() => {
  const onScroll = () => document.body.classList.toggle('scrolled', window.scrollY > 0);
  return {
    template: html`<header>…</header>`,
    onMount: () => {
      window.addEventListener('scroll', onScroll, { passive: true });
      onCleanup(() => window.removeEventListener('scroll', onScroll));
    },
  };
});
```

A component's `computed()`s, `linked()` signals and `effect()`s are disposed the same way (see
[Who Disposes a Computed or an Effect](state-management.md#who-disposes-a-computed-or-an-effect)). When it is destroyed,
`onDestroy` runs first, then the `onCleanup()` functions and disposals, in the order they were made. The components
in its template are destroyed before it, each in the same way.

Inside an `effect()`, `onCleanup()` belongs to that run of the effect: `fn` is called before the next run and when the
effect is disposed ([Cleaning Up Between Runs](signals.md#cleaning-up-between-runs)). Called anywhere else (in an event handler, or a store module),
`onCleanup()` throws in a development build: nothing would call `fn` there.

## Mounting

Use `mount()` to attach a component to the DOM:

```typescript
import { mount } from 'thane';
import { App } from './app.js';

const handle = mount(App);
```

`mount(component, options?)` takes the component, and options:

| Option              | Type                                  | Default         | Description                                                            |
| :------------------ | :------------------------------------ | :-------------- | :--------------------------------------------------------------------- |
| `target`            | `HTMLElement`                         | `document.body` | DOM element to mount into                                              |
| `props`             | `Record<string, any>`                 | `{}`            | Props for the root component                                           |
| `routes`            | the result of `defineRoutes()`        | _(none)_        | The component is the app's shell, and pages go into its `<router-outlet>` ([Routing](routing.md#mounting)) |
| `scrollRestoration` | `boolean` \| `ScrollRestorationConfig` | enabled         | With `routes`: [Scroll Restoration](routing.md#scroll-restoration)     |
| `transition`        | `RouteTransition`                     | _(none)_        | With `routes`: `viewTransition`, from `thane/router`, animates each change of page ([Route Transitions](routing.md#route-transitions)) |

`mount(Routes)` mounts the routes alone, without a shell.

### MountHandle

`mount()` returns a `MountHandle`:

```typescript
const handle = mount(App);

handle.root; // HTMLElement — the component's host element
handle.destroy(); // unmount and run onDestroy
```

### Unmount Helper

```typescript
import { unmount } from 'thane';

unmount(handle); // equivalent to handle.destroy()
```

## Child Components

Embed child components inside a parent's template using function-call syntax:

```typescript
import { Navbar } from './navbar.js';
import { Footer } from './footer.js';

export const App = defineComponent(
  () => html`
    ${Navbar()}
    <main>Content</main>
    ${Footer()}
  `,
);
```

The compiler automatically manages the child's lifecycle. When the parent is destroyed, all children are destroyed too.

## A Component That Uses Itself

A tree is a component whose template mounts the component again. TypeScript cannot work out the type of a `const` from
a value that names it (`TS7022`), so write the type out: `Component` with the type of its props.

```typescript
import { defineComponent, html, repeat, type Component } from 'thane';

type Folder = { name: string; folders: Folder[] };

export const FolderTree: Component<{ folder: Folder }> = defineComponent<{ folder: Folder }>(
  ({ props }) => html`
    <p>${props.folder.name}</p>
    <ul>${repeat(props.folder.folders, (inner) => html`<li>${FolderTree({ folder: inner })}</li>`, { key: 'name' })}</ul>
  `,
);
```

## Multiple Instances

Each component instance has independent state:

```typescript
template: html` ${Counter()} ${Counter()} `;
```

These two `Counter` instances maintain their own signal values.

## Several Components in One File

A file can declare several components. Each is compiled on its own, with its own template, bindings and
styles. A component the file does not export is private to it: the file's other components mount it like
any child, and no other file can import it.

```typescript
import { defineComponent, html, repeat, signal } from 'thane';

const OrderRow = defineComponent<{ order: Order }>(({ props }) => html`<li>${props.order.name}: ${props.order.total}</li>`);

export const Orders = defineComponent(() => {
  const orders = signal<Order[]>([]);
  return html`<ul>${repeat(orders(), (o) => OrderRow({ order: o }), { key: 'id' })}</ul>`;
});
```

A private component's selector is derived from its name like an exported one's (`OrderRow` → `order-row`).
Selectors must differ across the app: two components with one selector would share the class their styles
are scoped by and their hot updates, so the build fails for them (THANE013). Give one of them another name.

## One Return

A setup function returns once: one object, or one template (lint rule THANE412). The compiler builds one static template per component, so a setup cannot choose between templates with early returns. Choose inside the template instead:

<!-- fails: THANE412 -->
```typescript
// ❌ BAD — two returns
export const Profile = defineComponent(() => {
  const user = signal<User | null>(null);
  if (!user()) return html`<p>Loading…</p>`;
  return html`<p>${user()!.name}</p>`;
});
```

```typescript
// ✅ GOOD — one return; when() picks the branch, and narrows the user
export const Profile = defineComponent(() => {
  const user = signal<User | null>(null);
  return html`${when(user(), (u) => html`<p>${u.name}</p>`, html`<p>Loading…</p>`)}`;
});
```

Returns inside nested functions, such as event handlers and helpers defined in the setup, are not affected.

## A Template Alone

A component with nothing but a template returns the template itself, as in the examples above: it is the same as
returning `{ template }`. A component with styles or hooks returns the object.

← [Back to Docs](README.md)
