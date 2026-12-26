# Reactivity Rules

What an app has to get right for the page to follow its state, as numbered rules. Each rule is one line, an example
that builds, and an example the build refuses, with what the build prints for it.

**Every example on this page is run.** An example is a whole file, or the files it names: a line `// store.ts`
starts the file `src/store.ts`, and the rest is `src/main.ts`. The test suite builds each one as a project of its own
(`src/compiler/testing/reactivity-rules.test.ts`, part of `bun run test`). An example with output under it has to
make [`thane check`](cli.md#thane-check) print exactly that output, which is what a build is refused for, and any
other example has to pass the check with nothing reported. So this page cannot say what the compiler does not do.

The rules are about what changes on a page: signals, the bindings that follow them, props, conditionals, lists,
data that is loaded and changes that are saved.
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

The same variable in a computed, which then never runs again:

```ts
import { defineComponent, signal, computed, html } from 'thane';

export const Counter = defineComponent(() => {
  const count = signal(0);
  const double = count() * 2;
  const next = computed(() => double + 1);
  return html`<button @click=${count(count() + 1)}>${count()}, then ${next()}</button>`;
});
```

```text
src/main.ts:6:31 - error THANE417: `double` was read once from `count()` in setup, so this `computed` will not run again when that changes.
  fix: Read `count() * 2` here, in the place of `double`, or `untrack()` it in setup if once is meant.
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
  fix: Make `last` a `computed`, or a `linked()` signal when a handler writes it too, or write it where the change is made.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane418
```

<a id="sg-4"></a>

### SG-4. State that starts from other signals and is then written is a `linked` signal

`linked(fn)` holds the function's value, is written like any signal, and holds the function's value again when a
signal the function read changes. A field that starts from loaded data is one, and so is a selection that goes back
to the first row when its list changes. It is one signal where an effect that copies would be two that agree only
after the effect has run. A load that runs again gives a new object, which starts the field over while someone types
in it: read the one part through a computed, `const saved = computed(() => user()?.name ?? '')` and
`linked(() => saved())`, and it starts over when that part changes ([Linked Signals](signals.md#linked-signals)).

```ts
// store.ts
import { signal } from 'thane';

export const user = signal<{ id: number; name: string } | undefined>(undefined);
export const addresses = signal<{ id: number; street: string }[]>([]);

// main.ts
import { defineComponent, linked, html, repeat } from 'thane';
import { user, addresses } from './store.js';

export const EditUser = defineComponent(() => {
  const name = linked(() => user()?.name ?? '');
  const chosen = linked(() => addresses()[0]?.id);
  return html`
    <input bind:value=${name} />
    <ul>
      ${repeat(
        addresses(),
        (address) =>
          html`<li class:chosen=${chosen() === address.id} @click=${chosen(address.id)}>${address.street}</li>`,
        { key: 'id' },
      )}
    </ul>
  `;
});
```

Its function works out a value, as a computed's does (SG-3). A signal written in it:

```ts
import { defineComponent, signal, linked, html } from 'thane';

export const EditUser = defineComponent(() => {
  const user = signal({ id: 1, name: 'Ada' });
  const edited = signal(false);
  const name = linked(() => {
    edited(false);
    return user().name;
  });
  return html`<input bind:value=${name} @input=${edited(true)} /> ${edited() ? 'edited' : ''}`;
});
```

```text
src/main.ts:7:5 - error THANE418: `edited(false)` writes a signal inside the linked signal `name`, which only works out its value.
  fix: Make `edited` a `computed`, or a `linked()` signal when a handler writes it too, or write it where the change is made.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane418
```

A signal whose first value is read from another, which keeps that value when the other changes:

```ts
import { defineComponent, signal, html } from 'thane';

export const EditUser = defineComponent(() => {
  const user = signal({ id: 1, name: 'Ada' });
  const name = signal(user().name);
  return html`<input bind:value=${name} /><button @click=${user({ id: 2, name: 'Grace' })}>Next</button>`;
});
```

```text
src/main.ts:5:16 - error THANE417: `signal(user().name)` reads `user()` once, in setup, and will not follow it.
  fix: Write `linked(() => user().name)`, which follows it and can still be written, or `untrack()` the read if once is meant.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane417
```

An effect that copies one signal into another, which is the second way to write the same:

```ts
import { defineComponent, signal, effect, html } from 'thane';

export const EditUser = defineComponent(() => {
  const user = signal({ id: 1, name: 'Ada' });
  const name = signal('');
  effect(() => name(user().name));
  return html`<input bind:value=${name} /><button @click=${user({ id: 2, name: 'Grace' })}>Next</button>`;
});
```

```text
src/main.ts:6:3 - error THANE417: An effect that only copies `user().name` into `name` is a second way to write a signal that follows another.
  fix: Declare `name = linked(() => user().name)` in place of the signal and the effect.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane417
```

<a id="sg-5"></a>

### SG-5. An effect cleans up with `onCleanup()`, and what its function returns is not used

A run that starts something (a timer, a listener, a connection) says how to stop it with `onCleanup()`, where it
starts it. The function runs before the effect's next run, and when the effect is disposed, which for an effect of
a setup is when the component is destroyed.

```ts
import { defineComponent, effect, onCleanup, signal, html } from 'thane';

export const Clock = defineComponent(() => {
  const delay = signal(1000);
  const ticks = signal(0);
  effect(() => {
    const id = setInterval(() => ticks(ticks() + 1), delay());
    onCleanup(() => clearInterval(id));
  });
  return html`<p>${ticks()}</p>`;
});
```

The cleanup returned, as React's `useEffect` and Svelte's `$effect` take it:

```ts
import { defineComponent, effect, signal, html } from 'thane';

export const Clock = defineComponent(() => {
  const delay = signal(1000);
  const ticks = signal(0);
  effect(() => {
    const id = setInterval(() => ticks(ticks() + 1), delay());
    return () => clearInterval(id);
  });
  return html`<p>${ticks()}</p>`;
});
```

```text
src/main.ts:8:12 - error THANE428: `() => clearInterval(id)` is returned from an effect's function, and nothing calls what an effect returns.
  fix: Register it in the run instead: `onCleanup(() => clearInterval(id))`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane428
```

A function that is returned without being written there, which the build knows by its type:

```ts
import { defineComponent, effect, signal, html } from 'thane';

export const Clock = defineComponent(() => {
  const delay = signal(1000);
  const seen = signal(0);
  effect(() => delay.subscribe((ms) => seen(ms)));
  return html`<p>${seen()}</p>`;
});
```

```text
src/main.ts:6:16 - error THANE428: `delay.subscribe((ms) => seen(ms))` is returned from an effect's function, and nothing calls what an effect returns.
  fix: Register it in the run instead, `onCleanup(delay.subscribe((ms) => seen(ms)))`, or give the function a body in braces if it is no cleanup.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane428
```

An effect that writes a signal it reads, with another value each time:

```ts
import { defineComponent, effect, signal, html } from 'thane';

export const Search = defineComponent(() => {
  const query = signal('');
  const searches = signal(0);
  effect(() => {
    query();
    searches(searches() + 1);
  });
  return html`<input bind:value=${query} /> ${searches()} searches`;
});
```

```text
src/main.ts:8:5 - error THANE435: `searches(searches() + 1)` writes `searches` in an effect that reads it, with another value each time: it runs again without end.
  fix: Read it without following it, `untrack(() => searches())`, or write it in the handler that makes the change.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane435
```

<a id="sg-6"></a>

### SG-6. A computed reads what is declared before it

A computed works out its first value as it is made, and so does a linked signal: what its function reads has to
exist by then. Two computeds that read each other are a cycle, whichever comes first.

```ts
import { defineComponent, signal, computed, html } from 'thane';

export const Cart = defineComponent(() => {
  const price = signal(10);
  const quantity = signal(2);
  const total = computed(() => price() * quantity());
  const label = computed(() => `Total: ${total()}`);
  return html`<p>${label()}</p>`;
});
```

A computed that reads one declared after it, which would throw `ReferenceError: Cannot access 'total' before
initialization` as the component is made:

```ts
import { defineComponent, signal, computed, html } from 'thane';

export const Cart = defineComponent(() => {
  const price = signal(10);
  const quantity = signal(2);
  const label = computed(() => `Total: ${total()}`);
  const total = computed(() => price() * quantity());
  return html`<p>${label()}</p>`;
});
```

```text
src/main.ts:6:42 - error THANE431: The computed `label` reads `total` as it is made, and `total` is declared after it, so the read throws.
  fix: Declare `total` above it; if `total` reads it as well, work one of the two out from the signals both read.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane431
```

<a id="sg-7"></a>

### SG-7. Signals are made once, in a setup, a store or an async computed, and not in a computed

A computed's function can run again without a change in what it reads, and what it makes is made again. Signals
are made where their values arrive: in the setup, or in the run of the async computed that loads them.

```ts
import { defineComponent, signal, html, repeat } from 'thane';

export const Todos = defineComponent(() => {
  const rows = signal([{ id: 1, title: 'Milk' }].map((item) => ({ id: item.id, title: signal(item.title) })));
  return html`<ul>${repeat(rows(), (row) => html`<li @click=${() => row.title(row.title() + '!')}>${row.title()}</li>`, { key: 'id' })}</ul>`;
});
```

A signal for each row made in a computed, which starts over from its first title, and loses the write, when the
computed runs again:

```ts
import { defineComponent, signal, computed, html, repeat } from 'thane';

export const Todos = defineComponent(() => {
  const items = signal([{ id: 1, title: 'Milk' }]);
  const rows = computed(() => items().map((item) => ({ id: item.id, title: signal(item.title) })));
  return html`<ul>${repeat(rows(), (row) => html`<li @click=${() => row.title(row.title() + '!')}>${row.title()}</li>`, { key: 'id' })}</ul>`;
});
```

```text
src/main.ts:5:76 - error THANE432: `signal(item.title)` makes a signal inside the computed `rows`: each run makes it anew, and what was written to it is lost.
  fix: Make it once, in the setup or the store, or in the function of an async computed, which runs once for each load.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane432
```

<a id="sg-8"></a>

### SG-8. A signal is written with a new array or object, and what it holds is not changed

A signal tells what reads it when it is written with another value, and an array that was added to is the array it
was. A list is written with a new array, and an item that changes is a new object in it: its row is the one that is
made again.

```ts
import { defineComponent, signal, html, repeat } from 'thane';

export const Todos = defineComponent(() => {
  const todos = signal([{ id: 1, title: 'Milk', done: false }]);
  const add = () => todos([...todos(), { id: todos().length + 1, title: 'Bread', done: false }]);
  const finish = (id: number) => todos(todos().map((todo) => (todo.id === id ? { ...todo, done: true } : todo)));
  return html`
    <button @click=${add}>Add</button>
    <ul>${repeat(todos(), (todo) => html`<li class:done=${todo.done} @click=${finish(todo.id)}>${todo.title}</li>`, { key: 'id' })}</ul>
  `;
});
```

The array and its item changed where they are, which the page does not show:

```ts
import { defineComponent, signal, html, repeat } from 'thane';

export const Todos = defineComponent(() => {
  const todos = signal([{ id: 1, title: 'Milk', done: false }]);
  const add = () => {
    todos().push({ id: todos().length + 1, title: 'Bread', done: false });
  };
  return html`
    <button @click=${add}>Add</button>
    <ul>${repeat(todos(), (todo) => html`<li class:done=${todo.done} @click=${() => { todo.done = true; }}>${todo.title}</li>`, { key: 'id' })}</ul>
  `;
});
```

```text
src/main.ts:6:5 - error THANE434: `todos().push({ id: todos().length + 1, …` changes in place what `todos` holds: it is the same value still, so nothing updates.
  fix: Write a new array: `todos([...todos(), { id: todos().length + 1, title…])`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane434
src/main.ts:10:87 - error THANE434: `todo.done = true` changes in place something in what `todos` holds: it is the same value still, so nothing updates.
  fix: Write a new object into a new array: `todos(todos().map((x) => (x === … ? { ...x, done: … } : x)))`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane434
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
  fix: Write a handler that sets it: `@input=${(e) => note(e.currentTarget.value)}`.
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
src/main.ts:7:19 - error THANE007: A `repeat()` row has 2 root elements, and a row is one element, which the list clones and keeps track of.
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
src/main.ts:7:31 - error THANE403: The template `html`<li>${todo.title}</li>`` stands where the compiler does not compile it, and a template is no value when the code runs.
  fix: Make it a fragment, `const name = html`…``, placed in a template as `${name}`; markup that takes values is a component.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane403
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
  fix: Show it with a `when()` beside the list: `${when(items().length === 0, html`<p>…</p>`)}`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane011
```

## Async Computeds

<a id="as-1"></a>

### AS-1. A `computed` whose function is `async` loads its value, and is `undefined` until it has

The function runs when the computed is first read, and again when a signal it read changes. Nothing waits for it:
the computed is `undefined` until a run has ended and the last value that loaded from then on, and its type says so
(`user()` is a `User | undefined`). The function is given the `AbortSignal` of its run (AS-3), and what a run
threw is the computed's `error()` (AS-4), which a page that shows the computed shows too (AS-8).

```ts
import { defineComponent, signal, computed, html, when } from 'thane';

type User = { name: string };

export const Profile = defineComponent(() => {
  const id = signal(1);
  const user = computed(async (signal) => {
    const response = await fetch(`/api/users/${id()}`, { signal });
    return (await response.json()) as User;
  });
  return html`
    <button @click=${() => id(id() + 1)}>${user()?.name ?? 'Loading'}</button>
    ${when(user.error(), html`<p>Not loaded</p>`)}
  `;
});
```

The value read as if it had loaded:

```ts
import { defineComponent, signal, computed, html, when } from 'thane';

type User = { name: string };

export const Profile = defineComponent(() => {
  const id = signal(1);
  const user = computed(async (signal) => {
    const response = await fetch(`/api/users/${id()}`, { signal });
    return (await response.json()) as User;
  });
  return html`
    <button @click=${() => id(id() + 1)}>${user().name}</button>
    ${when(user.error(), html`<p>Not loaded</p>`)}
  `;
});
```

```text
src/main.ts:12:44 - error TS2532: Object is possibly 'undefined'.
```

<a id="as-2"></a>

### AS-2. Every signal an async computed reads is followed, before and after each `await`

The build compiles each `await` of the function, so a run goes on following what it reads when it resumes. A read
in a function the computed calls is followed up to that function's first `await`. So the function is written in the
call: one that is given by name is not compiled, and is followed up to its first `await` only.

```ts
import { defineComponent, signal, computed, html, when } from 'thane';

type User = { name: string };

export const Profile = defineComponent(() => {
  const id = signal(1);
  const shout = signal(false);
  const name = computed(async (signal) => {
    const response = await fetch(`/api/users/${id()}`, { signal });
    const user = (await response.json()) as User;
    return shout() ? user.name.toUpperCase() : user.name;
  });
  return html`
    <button @click=${() => shout(!shout())}>${name() ?? 'Loading'}</button>
    ${when(name.error(), html`<p>Not loaded</p>`)}
  `;
});
```

The function given by name: `shout()` is read after an `await`, a click changes nothing, and the build warns:

```ts
import { defineComponent, signal, computed, html, when } from 'thane';

type User = { name: string };

export const Profile = defineComponent(() => {
  const id = signal(1);
  const shout = signal(false);
  const load = async (signal: AbortSignal) => {
    const response = await fetch(`/api/users/${id()}`, { signal });
    const user = (await response.json()) as User;
    return shout() ? user.name.toUpperCase() : user.name;
  };
  const name = computed(load);
  return html`
    <button @click=${() => shout(!shout())}>${name() ?? 'Loading'}</button>
    ${when(name.error(), html`<p>Not loaded</p>`)}
  `;
});
```

```text
src/main.ts:13:25 - warning THANE429: `load` is given to `computed` by name, so the signals it reads after an `await` are not followed.
  fix: Write its body in the call, `computed(async (signal) => …)`, where the build follows it across each `await`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane429
```

<a id="as-3"></a>

### AS-3. A run gives one value, and the newest run wins

When a signal the function read changes while a run is in flight, a new run starts and the older one is overtaken:
its `signal` is aborted, its code stops at its next `await` with an `AbortError` (the error an aborted `fetch`
throws), and what it would have given is dropped. An answer that arrives late never replaces a newer one. Pass
`signal` to `fetch`, and the overtaken request is cancelled as well.

```ts
import { defineComponent, signal, computed, html, when } from 'thane';

export const Search = defineComponent(() => {
  const query = signal('');
  const results = computed(async (signal) => {
    const response = await fetch(`/api/search?q=${encodeURIComponent(query())}`, { signal });
    return (await response.json()) as string[];
  });
  return html`
    <input bind:value=${query} /> ${results()?.length ?? 0} found
    ${when(results.error(), html`<p>Not loaded</p>`)}
  `;
});
```

A `fetch` that is not given the signal goes on when its run is overtaken, and the build warns:

```ts
import { defineComponent, signal, computed, html, when } from 'thane';

export const Search = defineComponent(() => {
  const query = signal('');
  const results = computed(async () => {
    const response = await fetch(`/api/search?q=${encodeURIComponent(query())}`);
    return (await response.json()) as string[];
  });
  return html`
    <input bind:value=${query} /> ${results()?.length ?? 0} found
    ${when(results.error(), html`<p>Not loaded</p>`)}
  `;
});
```

```text
src/main.ts:6:28 - warning THANE424: `fetch(`/api/search?q=${encodeURICom…` in the async computed `results` is not given the run's `signal`: an overtaken run's request goes on.
  fix: Take the signal and pass it on: `computed(async (signal) => … fetch(url, { signal }) …)`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane424
```

A source that gives a value on each turn is not a run with one value:

```ts
import { defineComponent, signal, computed, html, when } from 'thane';

declare const ticks: (symbol: string, signal: AbortSignal) => AsyncIterable<number>;

export const Ticker = defineComponent(() => {
  const symbol = signal('ACME');
  const price = computed(async (signal) => {
    let last = 0;
    for await (const tick of ticks(symbol(), signal)) last = tick;
    return last;
  });
  return html`<b>${price()}</b>${when(price.error(), html`<p>Not loaded</p>`)}`;
});
```

```text
src/main.ts:9:5 - error THANE426: `for await` in the async computed `price` gives a value on each turn, and an async computed has one value for a run.
  fix: Keep the values in a `signal()`: an `effect()` opens the source and writes each one, and `onCleanup()` closes it.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane426
```

Values that keep arriving are a signal's. The effect opens the source for the symbol it reads, and `onCleanup()`
closes it when the symbol changes and when the component is destroyed:

```ts
import { defineComponent, signal, effect, onCleanup, html } from 'thane';

declare const connect: (symbol: string, each: (tick: number) => void) => () => void;

export const Ticker = defineComponent(() => {
  const symbol = signal('ACME');
  const price = signal(0);
  effect(() => {
    onCleanup(connect(symbol(), (tick) => price(tick)));
  });
  return html`<b>${price()}</b>`;
});
```

<a id="as-4"></a>

### AS-4. `loading()` says a run is in flight, and `error()` holds what the latest run threw

`loading()` is `true` from the start of a run to its end: the first load, and each one after it. `error()` is what
the latest run threw, and `undefined` when it threw nothing; a new run clears it. The value is kept through both:
during a reload and after a failure, `user()` is still the last value that loaded. `reload()` runs the function
again now.

```ts
import { defineComponent, signal, computed, html, when } from 'thane';

type User = { name: string };

export const Profile = defineComponent(() => {
  const id = signal(1);
  const user = computed(async (signal) => {
    const response = await fetch(`/api/users/${id()}`, { signal });
    if (!response.ok) throw new Error(`No user ${id()}`);
    return (await response.json()) as User;
  });
  return html`
    <p class:busy=${user.loading()}>${user()?.name}</p>
    ${when(user.error(), html`<p>${user.error()?.message} <button @click=${user.reload()}>Try again</button></p>`)}
  `;
});
```

`error()` is an `Error`, whatever the run threw: what is not one becomes the `message` of a new one, and its
`cause`. A template shows its `message`, as above. The error itself is not something a template shows:

```ts
import { defineComponent, signal, computed, html } from 'thane';

type User = { name: string };

export const Profile = defineComponent(() => {
  const id = signal(1);
  const user = computed(async (signal) => {
    const response = await fetch(`/api/users/${id()}`, { signal });
    return (await response.json()) as User;
  });
  return html`<p>${user()?.name} ${user.error()}</p>`;
});
```

```text
src/main.ts:11:36 - error TS1360: Type 'Error | undefined' does not satisfy the expected type 'ThaneContent'.
  Type 'Error' is not assignable to type 'ThaneContent'.
```

<a id="as-5"></a>

### AS-5. An async computed is a computed: what creates it owns it, and it cannot be written

One that a component's setup creates is disposed with the component, and disposing it aborts the run in flight: a
page that is left cancels its requests. Like any computed it has no value of its own to set. To load again, write a
signal it reads, or call `reload()`.

```ts
import { defineComponent, signal, computed, html, when } from 'thane';

type User = { name: string };

export const Profile = defineComponent(() => {
  const id = signal(1);
  const user = computed(async (signal) => {
    const response = await fetch(`/api/users/${id()}`, { signal });
    return (await response.json()) as User;
  });
  return html`
    <button @click=${user.reload()}>${user()?.name}</button>
    ${when(user.error(), html`<p>Not loaded</p>`)}
  `;
});
```

Written, to empty it:

```ts
import { defineComponent, signal, computed, html, when } from 'thane';

type User = { name: string };

export const Profile = defineComponent(() => {
  const id = signal(1);
  const user = computed(async (signal) => {
    const response = await fetch(`/api/users/${id()}`, { signal });
    return (await response.json()) as User;
  });
  return html`
    <button @click=${() => user(undefined)}>${user()?.name}</button>
    ${when(user.error(), html`<p>Not loaded</p>`)}
  `;
});
```

```text
src/main.ts:12:28 - error THANE419: `user` is a computed and cannot be written.
  fix: Write the signal it reads (`id`) instead.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane419
```

<a id="as-6"></a>

### AS-6. One async computed reads another with `await other.load()`

`load()` gives a promise of the other one's value: it waits for the run in flight, and rejects with what that run
threw, so the computed that awaits it fails when the other one fails. It follows the other one as a read does: when
`user` runs again, so does `team`.

```ts
// store.ts
import { signal, computed } from 'thane';

type User = { name: string; teamId: number };
type Team = { name: string };

export const id = signal(1);
export const user = computed(async (signal) => {
  const response = await fetch(`/api/users/${id()}`, { signal });
  return (await response.json()) as User;
});
export const team = computed(async (signal) => {
  const { teamId } = await user.load();
  const response = await fetch(`/api/teams/${teamId}`, { signal });
  return (await response.json()) as Team;
});

// main.ts
import { defineComponent, html, when } from 'thane';
import { team, user } from './store.js';

export const Profile = defineComponent(
  () => html`
    <p>${user()?.name} of ${team()?.name}</p>
    ${when(user.error() ?? team.error(), html`<p>Not loaded</p>`)}
  `,
);
```

A plain read gives the value there is now, which is `undefined` until the other one has loaded, and the one
before while it loads again:

```ts
// store.ts
import { signal, computed } from 'thane';

type User = { name: string; teamId: number };
type Team = { name: string };

export const id = signal(1);
export const user = computed(async (signal) => {
  const response = await fetch(`/api/users/${id()}`, { signal });
  return (await response.json()) as User;
});
export const team = computed(async (signal) => {
  const response = await fetch(`/api/teams/${user()?.teamId}`, { signal });
  return (await response.json()) as Team;
});

// main.ts
import { defineComponent, html, when } from 'thane';
import { team, user } from './store.js';

export const Profile = defineComponent(
  () => html`
    <p>${user()?.name} of ${team()?.name}</p>
    ${when(user.error() ?? team.error(), html`<p>Not loaded</p>`)}
  `,
);
```

```text
src/store.ts:12:46 - error THANE427: `user()` in the async computed `team` does not wait for `user`: it is `undefined` until that has loaded.
  fix: Wait for it: `await user.load()`, which gives its value, and fails when `user` fails.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane427
```

<a id="as-7"></a>

### AS-7. `when()` is given an async computed itself, and shows `loading`, then what loaded, or `failed`

`when(user, ready, { loading, failed })` shows what the computed has to show. `loading` shows until the first value
is in. `ready` shows from then on, whatever the value is, and stays on screen through every reload: it is a
template, or a function of what it loaded, `(u) => …`, in which `u` is the value without the `undefined` of AS-1.
`failed` shows while the latest run has failed (AS-4) and nothing that loaded answers what it asked: a first load,
or a load that a changed signal asked for. A read of the same thing that fails (`user.reload()`, or the reload after
an action) leaves `ready` on screen, and `user.error()` says that it failed. Either option can be left out, and
shows nothing then.

```ts
import { defineComponent, signal, computed, html, when } from 'thane';

type User = { name: string };

export const Profile = defineComponent(() => {
  const id = signal(1);
  const user = computed(async (signal) => {
    const response = await fetch(`/api/users/${id()}`, { signal });
    if (!response.ok) throw new Error(`No user ${id()}`);
    return (await response.json()) as User;
  });
  return html`
    ${when(user, (u) => html`<h1 class:stale=${user.loading()}>${u.name}</h1>`, {
      loading: html`<p>Loading…</p>`,
      failed: html`<p>${user.error()?.message} <button @click=${user.reload()}>Try again</button></p>`,
    })}
  `;
});
```

Given its value, `user()`, `when()` is a conditional on that value (WH-1), which has no states to show:

```ts
import { defineComponent, signal, computed, html, when } from 'thane';

type User = { name: string };

export const Profile = defineComponent(() => {
  const id = signal(1);
  const user = computed(async (signal) => {
    const response = await fetch(`/api/users/${id()}`, { signal });
    return (await response.json()) as User;
  });
  return html`
    ${when(user(), (u) => html`<h1>${u.name}</h1>`, { loading: html`<p>Loading…</p>` })}
    ${when(user.error(), html`<p>Not loaded</p>`)}
  `;
});
```

```text
src/main.ts:12:53 - error THANE014: `when()` is given the options `{ loading: html`<p>Loading…</p>` }` with `user()`, which is not an async computed.
  fix: Give it the async computed itself, `when(user, …)`, or a template as the else-branch: `when(c, html`…`, html`…`)`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane014
src/main.ts:12:55 - error TS2353: Object literal may only specify known properties, and 'loading' does not exist in type 'Fragment'.
```

<a id="as-8"></a>

### AS-8. An async computed that a template shows has its failure shown too

A load can fail, and a page that shows only what loaded then stays as it was: on its loading text after a first
load, on the old value after a reload. So the build refuses an async computed that a template shows while nothing
gives its failure somewhere to go: a `failed` template in a `when()` of it (AS-7), a read of its `error()` (AS-4),
or another async computed that waits for it with `load()` and fails with it (AS-6). One whose function catches its
own failures, and gives them as a part of its value, never fails. The files of the whole build count: a store's
computed is shown by a page.

```ts
// store.ts
import { signal, computed } from 'thane';

type User = { name: string };

export const id = signal(1);
export const user = computed(async (signal) => {
  const response = await fetch(`/api/users/${id()}`, { signal });
  if (!response.ok) throw new Error(`No user ${id()}`);
  return (await response.json()) as User;
});

// main.ts
import { defineComponent, html, when } from 'thane';
import { user } from './store.js';

export const Profile = defineComponent(
  () => html`
    ${when(user, (u) => html`<h1>${u.name}</h1>`, {
      loading: html`<p>Loading…</p>`,
      failed: html`<p>${user.error()?.message} <button @click=${user.reload()}>Try again</button></p>`,
    })}
  `,
);
```

Without `failed`, the page of a load that failed is empty, and says nothing:

```ts
// store.ts
import { signal, computed } from 'thane';

type User = { name: string };

export const id = signal(1);
export const user = computed(async (signal) => {
  const response = await fetch(`/api/users/${id()}`, { signal });
  if (!response.ok) throw new Error(`No user ${id()}`);
  return (await response.json()) as User;
});

// main.ts
import { defineComponent, html, when } from 'thane';
import { user } from './store.js';

export const Profile = defineComponent(
  () => html`${when(user, (u) => html`<h1>${u.name}</h1>`, { loading: html`<p>Loading…</p>` })}`,
);
```

```text
src/store.ts:6:14 - error THANE420: `user` is shown in a template, and nothing shows that it failed: no `failed` template, and no read of `user.error()`.
  fix: Give its `when()` one, `when(user, ready, { loading, failed })`, or show `user.error()`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane420
```

## Actions

<a id="ac-1"></a>

### AC-1. An action is an `async` function given to `action()`: a call never rejects, and `pending()` and `error()` are its state

`send('Hello')` runs the function, and gives a promise that is `true` when the function finished and `false`
when it threw: there is no `try` to write around a call. `pending()` is `true` from the start of a call until
every call in flight has ended. `error()` is what a call threw, from its end until another call starts: a call
that ends well does not clear what an earlier one threw. The function may write a signal after an `await`, as it
empties the draft here. What the server holds is not copied into one: it stays in the async computed that loaded
it, and the action shows its change with `optimistic()` (AC-2).

```ts
import { action, defineComponent, html, signal, when } from 'thane';

export const Contact = defineComponent(() => {
  const draft = signal('');
  const send = action(async (message: string) => {
    const response = await fetch('/api/messages', { method: 'POST', body: message });
    if (!response.ok) throw new Error(`Not sent: ${response.status}`);
    draft('');
  });
  const sendAndLeave = async () => {
    if (await send(draft())) history.back();
  };
  return html`
    <input bind:value=${draft} />
    <button @click=${send(draft())} disabled=${send.pending()}>Send</button>
    <button @click=${sendAndLeave} disabled=${send.pending()}>Send and go back</button>
    ${when(send.error(), html`<p>${send.error()?.message}</p>`)}
  `;
});
```

A function that waits for nothing saves nothing, and is a plain function:

```ts
import { action, defineComponent, html, signal, when } from 'thane';

export const Profile = defineComponent(() => {
  const name = signal('Ada');
  const rename = action((next: string) => {
    name(next);
  });
  return html`<button @click=${rename('Grace')}>${name()}</button>${when(rename.error(), html`<p>Not saved</p>`)}`;
});
```

```text
src/main.ts:5:25 - error TS2345: Argument of type '(next: string) => void' is not assignable to parameter of type '(next: string) => Promise<unknown>'.
  Type 'void' is not assignable to type 'Promise<unknown>'.
```

<a id="ac-2"></a>

### AC-2. An optimistic value is written in its action, and is there until the action has saved it

`user.optimistic(next)` in the function of an action shows a value over the async computed `user` at once: the
value the save is expected to give. When the function throws, the value is removed, and `user()` is what it loaded
again. When the function returns, `user` reloads, and the value is removed when what that gives is in: the page
goes from the optimistic value to the loaded one, with no other value between them. When that reload fails, the
value stays, with `user.error()`, until a later load gives a value.

```ts
import { action, computed, defineComponent, html, signal, when } from 'thane';

type User = { name: string };

export const Profile = defineComponent(() => {
  const draft = signal('');
  const user = computed(async (signal) => {
    const response = await fetch('/api/user', { signal });
    return (await response.json()) as User;
  });
  const rename = action(async (name: string) => {
    user.optimistic((current) => ({ ...current, name }));
    const response = await fetch('/api/user', { method: 'PUT', body: name });
    if (!response.ok) throw new Error(`Not saved: ${response.status}`);
  });
  return html`
    ${when(user, (u) => html`<h1>${u.name}</h1>`, {
      loading: html`<p>Loading…</p>`,
      failed: html`<p>${user.error()?.message}</p>`,
    })}
    <input bind:value=${draft} />
    <button @click=${rename(draft())} disabled=${rename.pending()}>Save</button>
    ${when(rename.error() ?? user.error(), (error) => html`<p>${error.message}</p>`)}
  `;
});
```

Outside an action nothing says when the value has been saved, or that it was not, so nothing would remove it:

```ts
import { computed, defineComponent, html, signal, when } from 'thane';

type User = { name: string };

export const Profile = defineComponent(() => {
  const draft = signal('');
  const user = computed(async (signal) => {
    const response = await fetch('/api/user', { signal });
    return (await response.json()) as User;
  });
  const rename = async (name: string) => {
    user.optimistic((current) => ({ ...current, name }));
    await fetch('/api/user', { method: 'PUT', body: name });
  };
  return html`
    <h1>${user()?.name}</h1>
    <input bind:value=${draft} />
    <button @click=${rename(draft())}>Save</button>
    ${when(user.error(), html`<p>Not loaded</p>`)}
  `;
});
```

```text
src/main.ts:12:10 - error THANE425: `user.optimistic()` is not written in the function of an action, and an optimistic value belongs to the action that saves it.
  fix: Call it in the function given to `action()`: `const save = action(async () => { user.optimistic(…); await … });`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane425
```

<a id="ac-3"></a>

### AC-3. Optimistic values apply in the order they were made, over the latest loaded value

Given a function, `optimistic()` keeps it, and what the computed shows is each function in turn, applied to the
value that loaded. So two actions in flight on one list both show, and when one has ended and the list has
reloaded, the other's is applied again over the new list.

```ts
import { action, computed, defineComponent, html, repeat, signal, when } from 'thane';

type Todo = { id: number; title: string };

const send = async (url: string, method: string, body?: string) => {
  const response = await fetch(url, { method, body });
  if (!response.ok) throw new Error(`Not saved: ${response.status}`);
};

export const Todos = defineComponent(() => {
  const draft = signal('');
  const todos = computed(async (signal) => {
    const response = await fetch('/api/todos', { signal });
    return (await response.json()) as Todo[];
  });
  const add = action(async (title: string) => {
    todos.optimistic((list) => [...list, { id: -Date.now(), title }]);
    await send('/api/todos', 'POST', title);
  });
  const remove = action(async (id: number) => {
    todos.optimistic((list) => list.filter((todo) => todo.id !== id));
    await send(`/api/todos/${id}`, 'DELETE');
  });
  return html`
    <input bind:value=${draft} />
    <button @click=${add(draft())}>Add</button>
    ${when(
      todos,
      (list) => html`
        <ul>
          ${repeat(list, (todo) => html`<li @click=${remove(todo.id)}>${todo.title}</li>`, { key: 'id' })}
        </ul>
      `,
      { loading: html`<p>Loading…</p>`, failed: html`<button @click=${todos.reload()}>Try again</button>` },
    )}
    ${when(todos.error(), (error) => html`<p>Not loaded: ${error.message}</p>`)}
    ${when(add.error(), html`<p>Not added: ${add.error()?.message}</p>`)}
    ${when(remove.error(), html`<p>Not removed: ${remove.error()?.message}</p>`)}
  `;
});
```

A value for one item of the list is given with the item's key. Two clicks on one line start two saves, and without
a key both values are kept: when the later save is the first to end, the earlier choice shows again. A value given
with a key takes the place of the one shown for that key, so the line shows the latest choice in whatever order
the saves end. When the later save throws while the earlier one is still in flight, the earlier choice shows
again.

```ts
import { action, computed, defineComponent, html, repeat, when } from 'thane';

type Line = { id: number; title: string; quantity: number };

export const Cart = defineComponent(() => {
  const cart = computed(async (signal) => {
    const response = await fetch('/api/cart', { signal });
    return (await response.json()) as Line[];
  });
  const change = action(async (id: number, quantity: number) => {
    cart.optimistic((lines) => lines.map((line) => (line.id === id ? { ...line, quantity } : line)), { key: id });
    const response = await fetch(`/api/cart/${id}`, { method: 'PUT', body: String(quantity) });
    if (!response.ok) throw new Error(`Not saved: ${response.status}`);
  });
  return html`
    ${when(
      cart,
      (lines) => html`
        <ul>
          ${repeat(
            lines,
            (line) => html`
              <li>
                ${line.title} x${line.quantity}
                <button @click=${change(line.id, line.quantity + 1)}>+</button>
              </li>
            `,
            { key: 'id' },
          )}
        </ul>
      `,
      { loading: html`<p>Loading…</p>`, failed: html`<button @click=${cart.reload()}>Try again</button>` },
    )}
    ${when(cart.error(), (error) => html`<p>Not loaded: ${error.message}</p>`)}
    ${when(change.error(), html`<p>Not saved: ${change.error()?.message}</p>`)}
  `;
});
```

A list worked out from a read of the computed is one fixed value: over a list that loads later it would show the
old one again, without what another action added. The build refuses it, with the function to write:

```ts
import { action, computed, defineComponent, html, repeat, signal, when } from 'thane';

type Todo = { id: number; title: string };

export const Todos = defineComponent(() => {
  const draft = signal('');
  const todos = computed(async (signal) => {
    const response = await fetch('/api/todos', { signal });
    return (await response.json()) as Todo[];
  });
  const add = action(async (title: string) => {
    todos.optimistic([...(todos() ?? []), { id: -Date.now(), title }]);
    await fetch('/api/todos', { method: 'POST', body: title });
  });
  return html`
    <input bind:value=${draft} />
    <button @click=${add(draft())}>Add</button>
    <ul>
      ${repeat(todos() ?? [], (todo) => html`<li>${todo.title}</li>`, { key: 'id' })}
    </ul>
    ${when(todos.error() ?? add.error(), html`<p>Not loaded, or not saved</p>`)}
  `;
});
```

```text
src/main.ts:12:5 - error THANE430: `todos.optimistic()` is worked out from `todos()`, and covers any value that loads before the save ends.
  fix: Give it a function of the value it covers: `todos.optimistic((shown) => [...(shown ?? []), { id: -Date.now(), title }])`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane430
```

<a id="ac-4"></a>

### AC-4. What a call of an action threw is in its `error()`, which something reads

A call never rejects (AC-1), so a failure is in the action's `error()` and nowhere else. The build refuses an
action whose `error()` nothing reads, in any file of the build: its save would fail with nothing on the page.

```ts
import { action, defineComponent, html, signal, when } from 'thane';

export const Profile = defineComponent(() => {
  const name = signal('Ada');
  const save = action(async () => {
    const response = await fetch('/api/name', { method: 'PUT', body: name() });
    if (!response.ok) throw new Error(`Not saved: ${response.status}`);
  });
  return html`
    <input bind:value=${name} />
    <button @click=${save()} disabled=${save.pending()}>Save</button>
    ${when(save.error(), html`<p>${save.error()?.message}</p>`)}
  `;
});
```

With its `pending()` shown and its `error()` not:

```ts
import { action, defineComponent, html, signal } from 'thane';

export const Profile = defineComponent(() => {
  const name = signal('Ada');
  const save = action(async () => {
    const response = await fetch('/api/name', { method: 'PUT', body: name() });
    if (!response.ok) throw new Error(`Not saved: ${response.status}`);
  });
  return html`
    <input bind:value=${name} />
    <button @click=${save()} disabled=${save.pending()}>Save</button>
  `;
});
```

```text
src/main.ts:5:9 - error THANE421: `save` is an action whose `error()` nothing reads, so a call of it that fails shows nothing.
  fix: Show it where the action is called: `${when(save.error(), html`<p>Not saved</p>`)}`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane421
```

An action that catches its own failures throws nothing, and its `error()` stays empty: every `await` of its
function is in the `try` block of a `try` whose `catch` and `finally` throw nothing. What it caught is shown the way
it chose:

```ts
import { action, defineComponent, html, signal, when } from 'thane';

export const Profile = defineComponent(() => {
  const name = signal('Ada');
  const status = signal('');
  const save = action(async () => {
    try {
      const response = await fetch('/api/name', { method: 'PUT', body: name() });
      status(response.ok ? 'Saved' : `Not saved: ${response.status}`);
    } catch {
      status('Not saved: no connection');
    }
  });
  return html`
    <input bind:value=${name} />
    <button @click=${save()} disabled=${save.pending()}>Save</button>
    ${when(status(), html`<p>${status()}</p>`)}
  `;
});
```

A `catch` that throws again, and tells nothing of what it caught, hands the failure to `error()`, which something
reads:

```ts
import { action, defineComponent, html, signal, when } from 'thane';

export const Profile = defineComponent(() => {
  const name = signal('Ada');
  const status = signal('');
  const save = action(async () => {
    try {
      await fetch('/api/name', { method: 'PUT', body: name() });
    } catch (error) {
      status('Not saved');
      throw error;
    }
  });
  return html`
    <input bind:value=${name} />
    <button @click=${save()} disabled=${save.pending()}>Save</button>
    ${when(status(), html`<p>${status()}</p>`)}
  `;
});
```

```text
src/main.ts:6:9 - error THANE421: `save` is an action whose `error()` nothing reads, so a call of it that fails shows nothing.
  fix: Show it where the action is called: `${when(save.error(), html`<p>Not saved</p>`)}`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane421
```

<a id="ac-5"></a>

### AC-5. A write after an `await` reads the signal again

What a function read from a signal before an `await` is the value of then. While it waits, anything else may
write the signal, and a write worked out from the old value puts that change back as if it had not happened. The
signal is read where it is written. The count below is the page's own: one that the server holds, such as the
likes of a post, is an async computed, and a like shows over it with `optimistic()` (AC-2).

```ts
import { action, defineComponent, html, signal, when } from 'thane';

export const Feedback = defineComponent(() => {
  const count = signal(0); // sent from this page
  const send = action(async () => {
    await fetch('/api/feedback', { method: 'POST' });
    count(count() + 1);
  });
  return html`<button @click=${send()}>Sent ${count()}</button>${when(send.error(), html`<p>Not sent</p>`)}`;
});
```

Two clicks, one after the other, both read `0`, and both write `1`:

```ts
import { action, defineComponent, html, signal, when } from 'thane';

export const Feedback = defineComponent(() => {
  const count = signal(0); // sent from this page
  const send = action(async () => {
    const n = count();
    await fetch('/api/feedback', { method: 'POST' });
    count(n + 1);
  });
  return html`<button @click=${send()}>Sent ${count()}</button>${when(send.error(), html`<p>Not sent</p>`)}`;
});
```

```text
src/main.ts:8:5 - error THANE422: `count(n + 1)` writes `count` from `n`, which was read before the `await`: a change made while it waited is lost.
  fix: Read the signal again after the `await`, in the write: `count(count() + 1)`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane422
```

<a id="ac-6"></a>

### AC-6. A signal that is written after an `await`, or in `.then()`, is written by an action

A value that is loaded is an async computed (AS-1), and a change that is saved is an action, which may write a
signal after an `await` (AC-1) and shows what it saves over the async computed with `optimistic()` (AC-2). A
signal written by hand when a promise settles is written whenever that happens:
of two loads the one that answers last wins, whichever was asked for last (AS-3), and a promise that rejects
writes nothing, so what said "loading" goes on saying it (AS-8).

```ts
import { action, computed, defineComponent, html, signal, when } from 'thane';

export const Search = defineComponent(() => {
  const query = signal('');
  const notice = signal('');
  const results = computed(async (signal) => {
    const response = await fetch(`/api/search?q=${encodeURIComponent(query())}`, { signal });
    return (await response.json()) as string[];
  });
  const keep = action(async () => {
    await fetch('/api/searches', { method: 'POST', body: query() });
    notice('Search kept');
  });
  return html`
    <input bind:value=${query} /> <button @click=${keep()}>Keep</button> ${notice()}
    ${when(results, (found) => html`<p>${found.length} found</p>`, {
      loading: html`<p>Searching…</p>`,
      failed: html`<p>Not found: ${results.error()?.message}</p>`,
    })}
    ${when(keep.error(), html`<p>Not kept</p>`)}
  `;
});
```

The same load by hand, in an effect that asks again for each query:

```ts
import { defineComponent, effect, html, signal } from 'thane';

export const Search = defineComponent(() => {
  const query = signal('');
  const results = signal<string[]>([]);
  const loading = signal(false);
  effect(() => {
    loading(true);
    fetch(`/api/search?q=${encodeURIComponent(query())}`)
      .then((response) => response.json())
      .then((found: string[]) => results(found))
      .finally(() => loading(false));
  });
  return html`<input bind:value=${query} /> ${loading() ? 'Searching…' : `${results().length} found`}`;
});
```

```text
src/main.ts:11:34 - error THANE423: `results(found)` writes a signal in `.then()` outside an `action()`: nothing knows which call started last, or that one failed.
  fix: A load is `computed(async (signal) => …)` in its signal's place; a save is `action(async () => …)`, which may write signals after its `await`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane423
src/main.ts:12:22 - error THANE423: `loading(false)` writes a signal in `.finally()` outside an `action()`: nothing knows which call started last, or that one failed.
  fix: A load is `computed(async (signal) => …)` in its signal's place; a save is `action(async () => …)`, which may write signals after its `await`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane423
```

<a id="ac-7"></a>

### AC-7. A value that the app loads itself is an async computed, and no signal that an action writes

An action saves a change that the user makes. What the app loads by itself, from `onMount`, in a setup or as a module
loads, is an async computed (AS-1): it knows that it loads and that it failed (AS-4), gives the newest answer (AS-3),
loads again with `reload()` and when a signal it reads changes (AS-2), and shows a change over what it loaded until the
change is saved (AC-2). The `key` says what a change sets, so of two changes of one thing the later shows, whichever
save answers first (AC-3).

```ts
import { action, computed, defineComponent, html, repeat, when } from 'thane';

type Task = { id: number; title: string };
const fetchTasks = async (signal: AbortSignal): Promise<Task[]> => (await fetch('/api/tasks', { signal })).json();

export const Tasks = defineComponent(() => {
  const tasks = computed(async (signal) => fetchTasks(signal));
  const remove = action(async (id: number) => {
    tasks.optimistic((shown) => (shown ?? []).filter((task) => task.id !== id), { key: `gone ${id}` });
    await fetch(`/api/tasks/${id}`, { method: 'DELETE' });
  });
  return html`
    <button @click=${tasks.reload()}>Refresh</button>
    <ul>
      ${repeat(tasks() ?? [], (task) => html`<li @click=${remove(task.id)}>${task.title}</li>`, { key: 'id' })}
    </ul>
    ${when(tasks.error() ?? remove.error(), (error) => html`<p>${error.message}</p>`)}
  `;
});
```

The same list, loaded in an action and kept in a signal:

```ts
import { action, defineComponent, html, repeat, signal, when } from 'thane';

type Task = { id: number; title: string };
const fetchTasks = async (): Promise<Task[]> => (await fetch('/api/tasks')).json();

export const Tasks = defineComponent(() => {
  const tasks = signal<Task[]>([]);
  const load = action(async () => {
    tasks(await fetchTasks());
  });
  return {
    template: html`
      <button @click=${load()}>Refresh</button>
      <ul>
        ${repeat(tasks(), (task) => html`<li>${task.title}</li>`, { key: 'id' })}
      </ul>
      ${when(load.error(), (error) => html`<p>${error.message}</p>`)}
    `,
    onMount: () => {
      load();
    },
  };
});
```

```text
src/main.ts:9:5 - error THANE436: `load()` loads `tasks`, and is called from `onMount`: a load is an async computed, and an action saves what the user changes.
  fix: Declare `const tasks = computed(async () => fetchTasks())`: `tasks.reload()` loads again, and `tasks.optimistic(…, { key })` shows a change.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane436
```

## What Only a Running App Shows

A build reads the code. It cannot see these, and a development build (`thane dev`, and `thane build` without
`--prod`) reports each as it happens, with an error that starts with `[thane]`:

- a signal written by a function that a computed calls, which is SG-3 where the build cannot read it: two calls
  deep, or in a package (one call deep it is refused: [THANE418](lint-rules.md#thane418)); see [A Computed Writes No Signal](signals.md#a-computed-writes-no-signal);
- `${label()}` where `label` has a type the build cannot read and turns out to be no signal
  ([Signals, Functions and Their Types](templates.md#signals-functions-and-their-types));
- signals that keep setting each other ([Circular Dependencies](signals.md#circular-dependencies));
- a `computed` whose function gave a promise, where the build could not read that from the function's type and so
  did not compile it as an async computed ([Async Computeds](api-reference.md#async-computeds));
- `onCleanup()` called where nothing would run it: outside a setup, an `onMount` and an effect's run
  ([Ownership](signals.md#ownership));
- `optimistic()` that runs after its action has ended, in a timer the action did not wait for
  ([Actions](api-reference.md#actions)).

A production build has none of these checks.

← [Back to Docs](README.md)
