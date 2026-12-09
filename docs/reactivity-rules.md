# Reactivity Rules

What an app has to get right for the page to follow its state, as numbered rules. Each rule is one line, an example
that builds, and an example the build refuses, with what the build prints for it.

**Every example on this page is run.** An example is a whole file, or the files it names: a line `// store.ts`
starts the file `src/store.ts`, and the rest is `src/main.ts`. The test suite builds each one as a project of its own
(`src/compiler/testing/reactivity-rules.test.ts`, part of `bun run test`). An example with output under it has to
make `thane build` and [`thane check`](cli.md#thane-check) print exactly that output, and any other example has to
pass the check with nothing reported. So this page cannot say what the compiler does not do.

The rules are about what changes on a page: signals, the bindings that follow them, props, conditionals and lists.
How a component is declared and what markup a template may hold is in [Lint Rules](lint-rules.md), which has an
entry for every code named here. When subscribers, computeds and effects run is in [Signals](signals.md).

## Signals

<a id="sg-1"></a>

### SG-1. A signal is read by calling it and written by calling it with a value, and a computed is only read

`count()` reads the signal and `count(5)` writes it. A `computed` is worked out from the signals its function
reads: it is read the same way, and it has no value of its own to set.

```ts
import { defineComponent, signal, computed, html } from 'thane';

export const Counter = defineComponent(() => {
  const count = signal(1);
  const doubled = computed(() => count() * 2);
  return html`<button @click=${() => count(count() + 1)}>${count()} doubled is ${doubled()}</button>`;
});
```

Writing the computed writes nothing:

```ts
import { defineComponent, signal, computed, html } from 'thane';

export const Counter = defineComponent(() => {
  const count = signal(1);
  const doubled = computed(() => count() * 2);
  return html`<button @click=${() => doubled(count() + 1)}>${count()} doubled is ${doubled()}</button>`;
});
```

```text
src/main.ts:6:38 - error THANE419: `doubled` is a computed and cannot be written.
  fix: Write the signal it reads (`count`) instead.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane419
```

<a id="sg-2"></a>

### SG-2. A read is followed in a template, in a `computed` and in an `effect`, and nowhere else

A component's setup runs once. A variable it fills from a signal holds the value the signal had then, so a template
that shows the variable would never change. Read the signal where it is shown, or in a `computed`. A value that is
meant to be read once is read with `untrack()`.

```ts
import { defineComponent, signal, computed, untrack, html } from 'thane';

export const Counter = defineComponent(() => {
  const count = signal(0);
  const double = computed(() => count() * 2);
  const first = untrack(() => count());
  return html`<p>${count()} doubled is ${double()}, and it started at ${first}</p>`;
});
```

A variable read once in the setup:

```ts
import { defineComponent, signal, html } from 'thane';

export const Counter = defineComponent(() => {
  const count = signal(0);
  const double = count() * 2;
  return html`<p>${count()} doubled is ${double}</p>`;
});
```

```text
src/main.ts:6:42 - error THANE417: `double` was read once from `count()` in setup and will not update.
  fix: Read `count() * 2` in the template, or make `double` a `computed`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane417
```

<a id="sg-3"></a>

### SG-3. A computed works out its value and writes no signal

A write in a computed would happen whenever something reads the computed, as often and in whatever order that is. A
value that depends on other signals is a computed of its own, and a side effect goes in an `effect()`.

```ts
import { defineComponent, signal, computed, effect, html } from 'thane';

export const Counter = defineComponent(() => {
  const count = signal(0);
  const double = computed(() => count() * 2);
  const last = computed(() => count());
  effect(() => {
    document.title = `Count: ${count()}`;
  });
  return html`<p>${double()} ${last()}</p>`;
});
```

A signal written while a computed works out its value:

```ts
import { defineComponent, signal, computed, html } from 'thane';

export const Counter = defineComponent(() => {
  const count = signal(0);
  const last = signal(0);
  const double = computed(() => {
    last(count());
    return count() * 2;
  });
  return html`<p>${double()} ${last()}</p>`;
});
```

```text
src/main.ts:7:5 - error THANE418: `last(count())` writes a signal inside the computed `double`, which only works out its value.
  fix: Make `last` a `computed` of its own, or write it in an `effect()`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane418
```

## Templates

<a id="tm-1"></a>

### TM-1. A template reads a signal by calling it, whatever holds the signal

The compiler knows a signal by its type, so it does not matter where one is declared: in the setup, in a store
module, as a member of an object. The binding subscribes to it and updates the one text or attribute it stands in.
Without the call, the template is given the signal itself, which is a function.

```ts
// store.ts
import { signal, computed } from 'thane';

export const stock = signal(3);
export const cart = { count: signal(1), total: computed(() => stock() * 2) };

// main.ts
import { defineComponent, signal, html } from 'thane';
import { stock, cart } from './store.js';

export const Basket = defineComponent(() => {
  const note = signal('');
  return html`
    <input @input=${(e) => note(e.currentTarget.value)} />
    <p title=${note()}>${stock()} in stock, ${cart.count()} in the cart, ${cart.total()} to pay</p>
  `;
});
```

Signals without their calls: as a handler, as an attribute's value and as text.

```ts
// store.ts
import { signal, computed } from 'thane';

export const stock = signal(3);
export const cart = { count: signal(1), total: computed(() => stock() * 2) };

// main.ts
import { defineComponent, signal, html } from 'thane';
import { stock, cart } from './store.js';

export const Basket = defineComponent(() => {
  const note = signal('');
  return html`
    <input @input=${note} />
    <p title=${note}>${stock} in stock, ${cart.count()} in the cart, ${cart.total} to pay</p>
  `;
});
```

```text
src/main.ts:7:21 - error THANE414: `@input=${note}` calls the signal `note` with the event, which sets it to the event.
  fix: Write a handler: `@input=${() => note(…)}`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane414
src/main.ts:8:16 - error THANE414: `${note}` is the signal `note` itself, a function, and not its value.
  fix: Call it: `${note()}`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane414
src/main.ts:8:24 - error THANE414: `${stock}` is the signal `stock` itself, a function, and not its value.
  fix: Call it: `${stock()}`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane414
src/main.ts:8:72 - error THANE414: `${cart.total}` is the signal `cart.total` itself, a function, and not its value.
  fix: Call it: `${cart.total()}`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane414
```

<a id="tm-2"></a>

### TM-2. A function that a template calls reads the signals itself

A binding that calls a function follows the signals the function reads. The compiler reads a function of the same
file, and follows any other function as it runs
([Functions of Another File](templates.md#functions-of-another-file)). Either way the function has to read the
signal when it is called: a variable of the setup that it uses is a value read once (SG-2).

```ts
// format.ts
import { signal } from 'thane';

export const currency = signal('EUR');
export const fmt = (n: number): string => `${n} ${currency()}`;

// main.ts
import { defineComponent, signal, html } from 'thane';
import { fmt } from './format.js';

export const Price = defineComponent(() => {
  const price = signal(2);
  const qty = signal(3);
  const total = () => price() * qty();
  return html`<p>${fmt(price())} each, ${fmt(total())} in all</p>`;
});
```

A function over a value that the setup read once:

```ts
import { defineComponent, signal, html } from 'thane';

export const Price = defineComponent(() => {
  const price = signal(2);
  const qty = signal(3);
  const sum = price() * qty();
  const total = () => `${sum} EUR`;
  return html`<p>${total()}</p>`;
});
```

```text
src/main.ts:8:20 - error THANE417: `total()` reads `sum`, which was read once in setup and will not update.
  fix: Read `price() * qty()` inside `total`, which runs each time the template needs it.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane417
```

<a id="tm-3"></a>

### TM-3. `bind:value` and `bind:checked` take the signal itself

A two-way binding shows the signal in the field and writes what is typed back to it, so it is given the signal and
not its value. There are these two: `bind:value` for a signal of a string, and `bind:checked` for one of a boolean.

```ts
import { defineComponent, signal, html } from 'thane';

export const Signup = defineComponent(() => {
  const email = signal('');
  const subscribe = signal(false);
  return html`
    <input type="email" bind:value=${email} />
    <input type="checkbox" bind:checked=${subscribe} />
    <p>${email()} ${subscribe() ? 'subscribes' : 'does not subscribe'}</p>
  `;
});
```

The signal's value in place of the signal:

```ts
import { defineComponent, signal, html } from 'thane';

export const Signup = defineComponent(() => {
  const email = signal('');
  return html`<input type="email" bind:value=${email()} />`;
});
```

```text
src/main.ts:5:48 - error TS1360: Type 'string' does not satisfy the expected type 'ThaneBind<"value">'.
  Type 'string' is not assignable to type 'ReadonlySignal<string>'.
```

A two-way binding there is not:

```ts
import { defineComponent, signal, html } from 'thane';

export const Signup = defineComponent(() => {
  const label = signal('');
  return html`<p bind:text=${label}></p>`;
});
```

```text
src/main.ts:5:18 - error THANE017: `bind:text` on `<p>` is not a two-way binding.
  fix: Use `bind:value=${signal}` or `bind:checked=${signal}`, the two there are.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane017
```

## Components

<a id="cp-1"></a>

### CP-1. A prop is read where it is shown, as `props.name`

A parent hands a child plain expressions. One that reads a signal stays live: the child follows it wherever it reads
`props.label`, in a binding, a `computed` or a function
([Props That Read a Signal](components.md#props-that-read-a-signal)). A signal handed down is called by the child
like any signal. Taking the props apart in the setup reads each of them once (SG-2).

```ts
import { defineComponent, signal, html, type ReadonlySignal } from 'thane';

const Size = defineComponent<{ label: string; count: ReadonlySignal<number> }>(
  ({ props }) => html`<span class=${props.label}>${props.count()} is ${props.label}</span>`,
);

export const Counter = defineComponent(() => {
  const count = signal(0);
  return html`
    <button @click=${() => count(count() + 1)}>Add</button>
    ${Size({ label: count() > 5 ? 'big' : 'small', count })}
  `;
});
```

The props taken apart in the setup:

```ts
import { defineComponent, signal, html } from 'thane';

const Size = defineComponent<{ label: string }>(({ props }) => {
  const { label } = props;
  return html`<span>${label}</span>`;
});

export const Counter = defineComponent(() => {
  const count = signal(0);
  return html`<div>${Size({ label: count() > 5 ? 'big' : 'small' })}</div>`;
});
```

```text
src/main.ts:5:23 - error THANE417: `label` was read once from `props` in setup and will not update.
  fix: Read `props.label` in the template, or make `label` a `computed`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane417
```

## Conditionals

<a id="wh-1"></a>

### WH-1. Content that comes and goes is a `when()`

`when(condition, template, otherwise)` shows the first template while the condition is truthy and the other one, or
nothing, while it is not. Each branch is compiled like any template, and the binding follows the signals the
condition reads. `&&` and a ternary of templates are JavaScript: they would pick a template once
([when()](directives/when.md)).

```ts
import { defineComponent, signal, when, html } from 'thane';

export const Panel = defineComponent(() => {
  const open = signal(false);
  return html`
    <button @click=${() => open(!open())}>Toggle</button>
    ${when(open(), html`<p>Open</p>`, html`<p>Closed</p>`)}
  `;
});
```

A template shown with `&&`:

```ts
import { defineComponent, signal, html } from 'thane';

export const Panel = defineComponent(() => {
  const open = signal(false);
  return html`<div>${open() && html`<p>Open</p>`}</div>`;
});
```

```text
src/main.ts:5:22 - error THANE404: `open() && html`<p>Open</p>`` shows a template with `&&`, and in a template a conditional is `when()`.
  fix: Write `${when(open(), html`<p>Open</p>`)}`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane404
```

<a id="wh-2"></a>

### WH-2. Each branch of a `when()` is a template

A branch is an `html` template, a fragment, a child component, or a function of the condition's value that returns
one. A value to show goes inside the branch's template.

```ts
import { defineComponent, signal, when, html } from 'thane';

export const Panel = defineComponent(() => {
  const open = signal(false);
  const label = signal('Open');
  return html`<div>${when(open(), html`<p>${label()}</p>`)}</div>`;
});
```

A value as the branch:

```ts
import { defineComponent, signal, when, html } from 'thane';

export const Panel = defineComponent(() => {
  const open = signal(false);
  const label = signal('Open');
  return html`<div>${when(open(), label())}</div>`;
});
```

```text
src/main.ts:6:20 - error THANE014: `when()`'s second argument, `label()`, is not a template.
  fix: Make it an `html` template, a fragment, a component call, or a function `(value) => html`…`` of the condition's value.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane014
```

<a id="wh-3"></a>

### WH-3. A signal that may be missing is read in a `when()` branch

A binding subscribes to its signal as the component mounts, so the signal has to be there. For one that may not be
(found in a list, or an optional prop), `when(found, (signal) => …)` builds the branch, and subscribes, only while
there is one.

```ts
import { defineComponent, signal, when, html, type Signal } from 'thane';

type Product = { id: number; title: string };

export const Detail = defineComponent<{ id: number }>(({ props }) => {
  const products = signal<Signal<Product>[]>([]);
  const found = products().find((product) => product().id === props.id);
  return html`${when(found, (product) => html`<h1>${product().title}</h1>`, html`<p>Not found</p>`)}`;
});
```

The same signal read with `?.`:

```ts
import { defineComponent, signal, html, type Signal } from 'thane';

type Product = { id: number; title: string };

export const Detail = defineComponent<{ id: number }>(({ props }) => {
  const products = signal<Signal<Product>[]>([]);
  const found = products().find((product) => product().id === props.id);
  return html`<h1>${found?.().title}</h1>`;
});
```

```text
src/main.ts:8:21 - error THANE018: `found?.()` reads a signal that may be missing, and a binding cannot follow a signal that is not there.
  fix: Read it inside `when(found, (s) => html`…${s()}…`)`, which binds the branch only while there is one.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane018
```

## Lists

<a id="rp-1"></a>

### RP-1. A list is a `repeat()`

`repeat(list, (item, index) => row, { key, empty })` keeps a row for each item and adds, moves and removes rows as
the list changes: `key` says what identifies an item, and without one a row goes by its position. A row follows
what it reads: the item, the index, a signal the item holds, and the component's own signals. `.map()` would build
the rows once ([repeat()](directives/repeat.md)).

```ts
import { defineComponent, signal, repeat, html, type Signal } from 'thane';

type Todo = { id: number; title: string; done: Signal<boolean> };

export const Todos = defineComponent(() => {
  const todos = signal<Todo[]>([]);
  const add = (): void => {
    todos([...todos(), { id: todos().length + 1, title: 'New', done: signal(false) }]);
  };
  return html`
    <button @click=${add}>Add</button>
    <ul>
      ${repeat(
        todos(),
        (todo, index) =>
          html`<li class:done=${todo.done()} @click=${() => todo.done(!todo.done())}>${index + 1}. ${todo.title}</li>`,
        { key: (todo) => todo.id },
      )}
    </ul>
  `;
});
```

Rows made with `.map()`:

```ts
import { defineComponent, signal, html } from 'thane';

type Todo = { id: number; title: string };

export const Todos = defineComponent(() => {
  const todos = signal<Todo[]>([]);
  return html`<ul>${todos().map((todo) => html`<li>${todo.title}</li>`)}</ul>`;
});
```

```text
src/main.ts:7:21 - error THANE404: `todos().map((todo) => html`<li>${todo.title}</l…` makes rows with `.map()`, and in a template a list is `repeat()`.
  fix: Write `${repeat(todos(), (todo) => html`<li>${todo.title}</li>`)}`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane404
```

<a id="rp-2"></a>

### RP-2. A row is one element

The list moves and removes a row by its element, so a row has exactly one, with everything else inside it.

```ts
import { defineComponent, signal, repeat, html } from 'thane';

type Term = { term: string; meaning: string };

export const Glossary = defineComponent(() => {
  const terms = signal<Term[]>([]);
  return html`<dl>${repeat(terms(), (t) => html`<div><dt>${t.term}</dt><dd>${t.meaning}</dd></div>`)}</dl>`;
});
```

A row of two elements:

```ts
import { defineComponent, signal, repeat, html } from 'thane';

type Term = { term: string; meaning: string };

export const Glossary = defineComponent(() => {
  const terms = signal<Term[]>([]);
  return html`<dl>${repeat(terms(), (t) => html`<dt>${t.term}</dt><dd>${t.meaning}</dd>`)}</dl>`;
});
```

```text
src/main.ts:7:10 - error THANE007: A `repeat()` row has 2 root elements, and a row is one element, which the list clones and keeps track of.
  fix: Wrap the row's content in one element.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane007
```

<a id="rp-3"></a>

### RP-3. The row and the options of a `repeat()` are written in the call

The compiler reads a list where it is written: the row is an arrow function, in the call, that returns its template,
and its parameters are two plain names, the item and its index. The options are an object written after it.

```ts
import { defineComponent, signal, repeat, html } from 'thane';

type Todo = { id: number; title: string };

export const Todos = defineComponent(() => {
  const todos = signal<Todo[]>([]);
  return html`<ul>${repeat(todos(), (todo) => html`<li>${todo.title}</li>`, { key: 'id' })}</ul>`;
});
```

A row function by its name:

```ts
import { defineComponent, signal, repeat, html } from 'thane';

type Todo = { id: number; title: string };

export const Todos = defineComponent(() => {
  const todos = signal<Todo[]>([]);
  const row = (todo: Todo) => html`<li>${todo.title}</li>`;
  return html`<ul>${repeat(todos(), row)}</ul>`;
});
```

```text
src/main.ts:8:19 - error THANE010: `repeat()`'s row, `row`, is not an arrow function, and the compiler reads a row's template in the call.
  fix: Write the row in the call: `repeat(items(), (item) => html`<li>${item.name}</li>`)`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane010
```

<a id="rp-4"></a>

### RP-4. The `empty` template of a `repeat()` is one static element

It is put in the list's place, as one element, while the list has no items. Nothing in it is followed, so a
`${…}` there would be shown as it is written. Text that changes goes in a `when()` next to the list.

```ts
import { defineComponent, signal, repeat, when, html } from 'thane';

export const Names = defineComponent(() => {
  const names = signal<string[]>([]);
  const noun = signal('names');
  return html`
    <ul>${repeat(names(), (name) => html`<li>${name}</li>`, { empty: html`<li class="empty">Nothing here</li>` })}</ul>
    ${when(names().length === 0, html`<p>No ${noun()} yet</p>`)}
  `;
});
```

A binding in the `empty` template:

```ts
import { defineComponent, signal, repeat, html } from 'thane';

export const Names = defineComponent(() => {
  const names = signal<string[]>([]);
  const noun = signal('names');
  return html`<ul>${repeat(names(), (name) => html`<li>${name}</li>`, { empty: html`<li>No ${noun()}</li>` })}</ul>`;
});
```

```text
src/main.ts:6:10 - error THANE011: `repeat()`'s `empty` template, `<li>No ${noun()}</li>`, has a `${…}`, and it is static: the expression would be shown as written.
  fix: Compute the text outside the template, or put a `when()` next to the list.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane011
```

## What Only a Running App Shows

A build reads the code. It cannot see these, and a development build (`thane dev`, and `thane build` without
`--prod`) reports each as it happens, with an error that starts with `[thane]`:

- a signal written by a function that a computed calls, which is SG-3 where the build cannot read it
  ([A Computed Writes No Signal](signals.md#a-computed-writes-no-signal));
- `${label()}` where `label` has a type the build cannot read and turns out to be no signal
  ([Signals, Functions and Their Types](templates.md#signals-functions-and-their-types));
- signals that keep setting each other ([Circular Dependencies](signals.md#circular-dependencies));
- `onCleanup()` called where nothing would run it: outside a setup, an `onMount` and an effect's run
  ([Ownership](signals.md#ownership)).

A production build has none of these checks.

← [Back to Docs](README.md)
