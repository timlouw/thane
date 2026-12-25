# Templates

Thane uses tagged template literals for HTML. At build time, the compiler transforms `html` templates into static `<template>` elements, then generates binding code that reaches the exact DOM nodes that need updating and subscribes them to their signals.

`html`, `css` and the [directives](directives/README.md) are imported from `thane`:

```typescript
import { html, css, when, repeat } from 'thane';
```

They exist only at build time: the compiler turns each use into DOM code, so none of them adds to the bundle. The compiler finds them by name, so import them under their own names ([THANE413](lint-rules.md#thane413--no-aliased-thane-import)). The examples below leave the imports out, and show a template as the setup returns it: alone, or as the `template` of the object it returns ([Components](components.md)).

## Basic Template

```typescript
return html`<h1>Hello, world!</h1>`;
```

Static content is cloned from a pre-built `<template>` element — no runtime parsing.

## Text Bindings

Embed signal reads directly in the template. Only the specific text node updates when the signal changes:

```typescript
const count = signal(0);

html`<p>Count: ${count()}</p>`;
```

The compiler places an empty comment on each side of the dynamic text. At runtime, a subscription updates only the text node between them.

### Mixed Content

Combine static text with multiple dynamic values in a single element:

```typescript
html`<p>Name: ${first()} ${last()}</p>`;
```

Each binding gets its own text node — updating `first` doesn't touch the `last` text node.

### Functions and Helpers

A call to a function the component declares is not a signal read: the binding follows the signals the
function reads, wherever they are declared: in the setup, at the top of the file, or in a store module the file
imports. A `get` of an object or a class is followed the same way: `${cart.count}`, where it reads a signal.

```typescript
import { currency } from './store.js'; // export const currency = signal('EUR');

const price = signal(2);
const qty = signal(3);
const total = () => price() * qty(); // follows price and qty
const format = (n: number) => `${n} ${currency()}`; // follows its argument's signals, and currency
const label = () => 'Total'; // reads no signal: rendered once

html`<p>${label()}: ${total()}, ${format(price())}</p>`;
```

This covers the functions declared in the component's setup and at the top of its file, and the helpers they
call. A helper that calls what the compiler cannot read (a function of another file, or a signal or a function it
is handed as a parameter) is followed as it runs ([Functions of Another File](#functions-of-another-file)).

### Signals, Functions and Their Types

A template calls a signal and a function the same way: `name()`. The compiler tells them apart by their types,
which the build's type check reads, so it does not matter where a name comes from or what holds it:

```typescript
import { stock, stockLabel, cart } from './store.js';
// export const stock = signal(3);
// export const stockLabel = () => `${stock()} left`;
// export const cart = { count: signal(1), total: computed(() => stock() * 2) };

const form = { name: signal('') };

html`<p>${stock()} ${stockLabel()} ${cart.count()} ${cart.total()} ${form.name()}</p>`;
```

| What the binding calls | How it follows it |
| :--------------------- | :---------------- |
| A signal or a `computed`, by its name or as a member of an object that stays the same one: `stock()`, `cart.count()`, `form.name()` | It subscribes to that signal |
| A function the component's file declares: `total()` | It subscribes to the signals the function reads ([Functions and Helpers](#functions-and-helpers)) |
| Any other function: `stockLabel()`, `fmt(price())`, `form.validate(name())` | It is followed as it runs ([Functions of Another File](#functions-of-another-file)) |
| A signal reached through a value that can change: `user().nick()`, `form?.name()`, a signal a row's item holds, `todo.done()` | It is followed as it runs |
| A function of the language or the browser: `title.trim()`, `names.join(', ')`, `String(n)`, `Date.now()` | It reads no signal: the binding follows the signals around it |

The object can be one the setup may not have: in ``when(found, (item) => html`…${item.name()}…`)``, the branch
subscribes to `found.name`.

**What the build cannot type** (a value typed `any`, or one that is a signal in one case and a function in
another) may be a function, so a binding that calls it is followed as it runs. One call is the exception: a name
called without arguments in a template, `${label()}`, is read as a signal, as it is written. A development build
checks that as the component mounts, and throws when the name is not one:

```
[thane] `label()` in `App`'s template is not a signal, so its binding cannot follow it. Give `label` a type the build can read, or write `computed(() => label())` and call that.
```

**Without a type check** the compiler goes by how a call is written. That is every file of a project without a
`tsconfig.json`, where the check cannot run (the build says so), and a file the project's `tsconfig.json` leaves
out of `include`. There:

- a name called without arguments in a template is read as a signal, with the same check in a development build;
- a call is followed as it runs when it is of a member of an imported object, or, with arguments, of an imported
  function, a function the setup gets from a call or takes out of an object, or a function prop; so is a helper
  that calls an imported name;
- a signal or a function that an object of the component or a row's item holds is not followed.

Give the project a `tsconfig.json` that covers its sources, as `thane init` writes it.

### Functions of Another File

The compiler reads one file at a time, so it cannot see what a function of another file reads. A binding that
calls one is followed as it runs instead: it runs once, the signals that were read meanwhile are noted, whichever
function read them, and it runs again when one of them changes.

```typescript
import { fmt, priceLabel } from './format.js';
// export const fmt = (n: number) => `${n} ${currency()}`;
// export const priceLabel = () => `${price()} ${currency()}`;

html`<p>${fmt(price())} ${priceLabel()}</p>`; // each follows price, and the currency that its function reads
```

A binding is followed this way when it calls, with or without arguments:

- a function imported from another module, or a member of an imported object: `fmt(price())`, `priceLabel()`,
  `i18n.t('title')`
- a function the setup gets from a call or takes out of an object: `t('title')` after `const t = useI18n()` or
  `const { t } = i18n`
- a function that an object of the component or a row's item holds: `form.validate(name())`, `todo.format(2)`
- a function prop: `props.format(price())`, `props.label()`
- a signal reached through a value that can change, such as one a row's item holds: `user().nick()`, `todo.done()`
- a helper of the component that calls one of these, or that calls a signal or a function it is handed:
  `const twice = (read: () => number) => read() * 2`

It can be a text, an attribute, a `class:name`, a style, the condition of `when()` or the list of `repeat()`, at any
depth. In a row it follows the row's item and index too.

Such a binding is an [effect](signals.md#effects): it runs again after the write that caused it has notified its
subscribers, and once for a `batch()`. An error its function throws does not stop the component from mounting:
it is reported as an uncaught error, and the binding runs again at the next change. The first one in an app adds the
effect code to the bundle (about 0.5 KB, 0.2 KB gzipped), unless the app calls `effect()` already.

Every other binding subscribes to the signals it names. A function of the language or the browser
(`String(count())`, `price().toFixed(2)`, `item.name.trim()`) and thane's own functions read no signal the compiler
does not see. A prop of a child component is followed the same way as a binding: `Card({ label: fmt(price()) })`
gives the child a label that is followed as it runs
([Props That Read a Signal](components.md#props-that-read-a-signal)).

## Attribute Bindings

Bind a dynamic value to an attribute by writing the expression as its value:

```typescript
html`
  <img src=${imageUrl()} alt=${description()} />
  <input value=${query()} placeholder="Search..." />
  <a class="btn ${kind()}" href="/items/${id()}">Open</a>
`;
```

Static text around an expression is kept: `class="btn ${kind()}"` writes `btn primary`. Such a
value is text, so a `null` or `undefined` in it is written as that word (`btn null`): give `''`
where it adds nothing. Most attributes are written with `setAttribute`. Form and state attributes
of an HTML element are written as DOM properties, so their values keep their JavaScript meaning:
`value`, `checked`, `selected`, `disabled`, `open`, `hidden`, `readonly`, `required`, `multiple`,
`indeterminate` and `muted` (`checked=${false}` unchecks; `value=${name()}` moves the field's live
value). Inside an `<svg>` every attribute is written with `setAttribute`. `&amp;` and the other character
references mean in the text around an expression what they mean in HTML: `href="/search?a=1&amp;b=${id()}"`. A prefix on the name
means nothing, so one is a build error (THANE006): `:src`, `.value` and `?disabled` are written
`src`, `value` and `disabled`.

A binding that gives `null` or `undefined` leaves its attribute out, and writes it again when it gives a value:
`aria-current=${id === selected() ? 'page' : undefined}` is on the selected row and on no other. `true` and
`false` are written as those words, which is what `aria-pressed`, `aria-expanded` and `draggable` take. For
`class` and `value`, `null` and `undefined` are no class and an empty field: `value=${user()?.name}` is empty
until the user has loaded. The other properties are true or false, and on an HTML element the type check takes
nothing else for one: `disabled=${busy()}`. `null` and `undefined` switch it off. Text is not read as "present"
there, since `''` is false to a property, so `disabled=${busy() ? '' : null}`, the way an attribute is switched
on, would never disable anything: it is a type error (`TS1360`, naming `ThaneTrueOrFalse`), and so is a number.
`hidden` also takes `'until-found'`, and a custom element's property takes what its class says.

A `<select>` shows the option its value names, whenever its options come. A browser takes a select to its first option
when the named one is not there yet, or goes; so where a binding makes the options, as a `repeat()` over a list that
is loaded does, the value is written again each time they change, before the page is painted:

```typescript
html`
  <select bind:value=${country}>
    ${repeat(countries(), (item) => html`<option value=${item.code}>${item.name}</option>`, { key: 'code' })}
  </select>
`;
```

While no option has the value, the select shows none.

A binding writes its element when its signal changes, and at no other time, so what the user does to a field
stays on screen until then. After a tick on `<input type="checkbox" checked=${done()} />`, the box is ticked
while `done()` is still `false`; a handler that declines the change and leaves `done` as it was (or writes
`false` to it again, which is no change) leaves the tick on screen. Bind the box to the signal, and write the
signal back where the change is declined: in `<input type="checkbox" bind:checked=${done} @change=${save} />`
the tick writes `true` to `done`, and `done(false)` in `save` unticks the box
([Two-Way Bindings](#two-way-bindings)).

### Class Toggles

`class:name=${condition}` adds the class while the condition is truthy and removes it while it is not, next to the
element's static classes:

```typescript
html`<input class="field" class:invalid=${errors().email !== ''} class:filled=${email() !== ''} />`;
```

Each toggle writes its own class (`classList.toggle`), so the classes do not need to be assembled into one string. A whole
`class=${…}` binding replaces every class of the element, toggled ones included, so an element has one form or the
other: both on one element, and a `class:` without a condition, are build errors (THANE017).

### Two-Way Bindings

`bind:value=${signal}` shows a signal in a field and writes what is typed back into it; `bind:checked=${signal}` does the
same for a checkbox:

```typescript
const email = signal('');
const subscribe = signal(false);
const plan = signal('basic');

html`
  <input type="email" bind:value=${email} />
  <input type="checkbox" bind:checked=${subscribe} />
  <select bind:value=${plan}>
    <option value="basic">Basic</option>
    <option value="pro">Pro</option>
  </select>
`;
```

Each is the property's binding (`value=${email()}`) and the listener that writes the signal: `input` for an input or a
textarea, `change` for a select and a checkbox. The type check takes a writable signal of a string for `bind:value` and
of a boolean for `bind:checked`: a `computed()` or a `Signal<number>` there is a type error. Any other `bind:` is a
build error (THANE017).

Radio buttons are one choice, so a group has one signal, which each radio compares and writes:

```typescript
const size = signal('s');

html`
  <label><input type="radio" name="size" checked=${size() === 's'} @change=${size('s')} /> Small</label>
  <label><input type="radio" name="size" checked=${size() === 'l'} @change=${size('l')} /> Large</label>
`;
```

A browser tells a page which radio is chosen, and not which one no longer is, so `bind:checked` on each would leave
its signal `true`: it is a build error (THANE017).

A handler for the same event may be written beside a binding. It runs after the binding has written the signal,
wherever in the tag it stands: in `<input bind:value=${email} @input=${check} />`, `check` reads what was typed
from `email()`. A field's `value` is bound once: `bind:value` beside a `value=${…}` is a build error
([THANE009](lint-rules.md#thane009)), as any attribute written twice is. In a `repeat()` row, a signal the
row's item holds is bound the same way: `bind:value=${todo.title}` shows it and writes what is typed into it.

A field that starts from other state, such as the name of a loaded user, is bound to a
[linked signal](signals.md#linked-signals): `const name = linked(() => user()?.name ?? '')` shows the loaded name,
keeps what is typed, and shows the loaded name again when `user` changes.

## Style Bindings

Bind the whole inline style, or individual properties:

```typescript
html`
  <div style=${'color:' + textColor()}>Styled text</div>
  <div style="color: ${textColor()}; width: ${width()}px">Per property</div>
`;
```

The first form writes `style.cssText`. The second binds each declaration on its own; in a
`repeat()` row, a style with a declaration that reads the row's item is one binding, the whole `style`. Static text next to an
expression belongs to the value: `width: ${width()}px` writes `40px`, and
`margin: ${y()}px ${x()}px` is one binding that reads both signals. A style with `!important` beside an expression, or
with an expression that gives declarations of its own (`style="color: red; ${extra()}"`), is one binding, the whole `style`.

## Ternary Expressions

Use ternary operators for conditional text:

```typescript
html`<span>${count() > 0 ? 'Positive' : 'Zero or negative'}</span>`;
```

A ternary chooses between values. Between templates, the conditional is [`when()`](directives/when.md): see
[Coming from React or Lit](#coming-from-react-or-lit). Text is chosen with a ternary and not with `&&`:
`${count() > 0 && 'Positive'}` would show the text `false`, and is a build error (THANE404).

## Nullish Coalescing

Use `??` for fallback values:

```typescript
html`<p>${username() ?? 'Anonymous'}</p>`;
```

## HTML Fragment Injection

Assign a template to a `const` variable, then embed it:

```typescript
const header = html`<h1>Welcome</h1>`;
const footer = html`<footer>© 2024</footer>`;

html`
  ${header}
  <main>Content</main>
  ${footer}
`;
```

This injects the pre-built HTML fragment at that position.

## Whitespace

Compiled templates keep the text you write, with whitespace tidied the same way in development and production builds:

- A space you write on a line is a space on the page, and a run of them is one: `<b>x</b> <i>y</i>` renders as "x y", and so do `<b>Total:</b> ${total()}`, ``<b>x</b> ${when(open(), html`<i>y</i>`)}`` and `<b>x</b> ${Badge()}`.
- Whitespace that holds a line break is the layout of your file, and goes: between two elements, directives or components, and at the start and the end of an element's content. Beside text and beside a `${value()}` it is one space.
- Whitespace around a `${…}` that is all its element holds goes: `<td> ${name()} </td>` is `<td>${name()}</td>`.
- An attribute's value is kept as you write it, but `class`, whose names one space separates. A no-break space is a character like any other.
- An HTML comment is a note in your source: the page has none, and markup that is commented out is not compiled.
- Inside `<pre>`, `<textarea>`, `<script>` and `<style>`, content is kept exactly as written. A `${…}` in the
  content of a `<textarea>`, a `<title>`, a `<style>` or a `<script>` is a build error
  ([THANE009](lint-rules.md#thane009)): that content is text. A textarea is bound by `value=${…}` or `bind:value`.

## Escapes

Templates are JavaScript template literals, and their escapes mean what they mean in any template literal: `\${` writes a literal `${`, which is text and not a binding, and `` \` `` writes a backtick.

```typescript
html`<code>\${price}</code>`; // renders "${price}"
```

## What a `${…}` Takes

The type check that `thane build`, `thane dev` and `thane check` run (and the editor, with
[the plugin](event-handling.md#in-the-editor)) checks each value against what its position takes:

| Position | Takes |
|:---------|:------|
| Content, `<p>${value}</p>` | text, a number, `true` or `false`, nothing (`null`, `undefined`), or a template: an `html` template, a fragment, a child component call or a directive |
| In a tag, `<p class=${value}>` | text, a number, `true` or `false` (written as those words), or nothing (`null`, `undefined`), which leaves the attribute out |
| A true-or-false attribute of an HTML element, `<button disabled=${value}>` | `true`, `false` or nothing: `checked`, `selected`, `disabled`, `open`, `hidden`, `readonly`, `required`, `multiple`, `indeterminate`, `muted` |
| An event attribute, `@click=${…}` | a handler for that event, or an expression that runs on it (see [Event Handling](event-handling.md)) |

`true` and `false` in content show as those words: only `null` and `undefined` show nothing. So
`${done() && 'Done'}` shows `false` while `done()` is false; write `${done() ? 'Done' : ''}`.

An object, which would show as `[object Object]`, and a promise are type errors where they are written. A signal
without its call, `${count}` or `when(open, …)`, is a build error of its own, whose fix is the call
([THANE414](lint-rules.md#thane414)).

```typescript
html`<p>${user()}</p>`;
// error TS1360: Type '{ name: string; }' does not satisfy the expected type 'ThaneContent'.
html`<p>${user().name}</p>`; // ✅
```

## Element Refs

A ref names an element of the template, for the code that needs the element itself: focus, measuring, a canvas, a
library that takes a node. Create it in the setup with `ref()`, typed with the element, and put it in the element's tag:

```typescript
import { defineComponent, html, ref } from 'thane';

export const Search = defineComponent(() => {
  const input = ref<HTMLInputElement>();
  return {
    template: html`<input ${input} type="search" />`,
    onMount: () => input.el.focus(),
  };
});
```

The compiled template assigns the element to `input.el` when it binds, from the path it reaches the element by, before
`onMount` runs; there is no query. A ref in a `when()` branch is the element while the branch shows, and `null` while it
is hidden. In the setup itself, before the template is bound, `el` is `null`: read it in `onMount` or a handler. The type
check checks the ref's type against the tag: a `ref<HTMLCanvasElement>()` on an `<input>` is a type error.

A ref names one element, so one in a list row is a build error (THANE016): read the element the event happened on in a
handler (`e.target`), or give the row a component that holds the ref. Any other `${…}` alone in a tag is a build error too:
in a tag, a value is an attribute's (`name=${…}`) or a ref.

## Child Components in Templates

Embed child components using their function-call syntax:

```typescript
import { Navbar } from './navbar.js';

html`
  ${Navbar()}
  <main>Page content</main>
`;
```

A component whose props are all optional, or that has none, is called without them, `Navbar()`; one with a required prop
takes its props, `Card({ title })`. The compiler manages the child's lifecycle and binding initialization.

---

## Rules and Constraints

### Fragments

An `html` template can be a fragment of another: a `const` of the component or the module, used as `${name}`
wherever markup goes, as a `when()` branch or state, or as a `repeat()` empty template. An `html` template can also
be written as a whole `${…}`. The compiler inlines each fragment where it is used, so a fragment costs nothing
at run time, and it can be used any number of times:

```typescript
const spinner = html`<span class="spinner"></span>`;

export const Orders = defineComponent(() => {
  const empty = html`<li>No orders</li>`;
  const failed = html`<p>The orders did not load.</p>`;
  return html`
    ${when(orders, (list) => html`<ul>${repeat(list, (o) => html`<li>${o.name}</li>`, { empty })}</ul>`, {
      loading: spinner,
      failed,
    })}
  `;
});
```

#### Coming from React or Lit

A template has one conditional, `when()`, and one list, `repeat()`. JavaScript's own control flow of templates, a
ternary, an `&&` and a `.map()`, is a build error (THANE404), and its message is the line to write:

<!-- fails: THANE404 -->
```typescript
// ❌ BAD
html`
  ${open() ? html`<p>Open</p>` : html`<p>Closed</p>`}
  ${error() && html`<p class="error">${error()}</p>`}
  <ul>${items().map((item) => html`<li>${item.name}</li>`)}</ul>
`;
```

```typescript
// ✅ GOOD
html`
  ${when(open(), html`<p>Open</p>`, html`<p>Closed</p>`)}
  ${when(error(), html`<p class="error">${error()}</p>`)}
  <ul>${repeat(items(), (item) => html`<li>${item.name}</li>`)}</ul>
`;
```

| Written                     | Write                                    |
| :-------------------------- | :--------------------------------------- |
| `c ? A : B`                 | `when(c, A, B)`                          |
| `c ? A : null`              | `when(c, A)`                             |
| `c ? null : B`              | `when(!c, B)`                            |
| `c && A`                    | `when(c, A)`                             |
| `a ? A : b ? B : C`         | `when(a, A, when(b, B, C))`              |
| `items.map((item, i) => A)` | `repeat(items, (item, i) => A)`          |

`A`, `B` and `C` are templates: an `html` template, a fragment or a child component call. A ternary of text is a
value, and stays one: `${n > 0 ? 'Positive' : 'None'}` is a text binding, and so is a `.map()` whose result is
text (`${tags().map((tag) => tag.name).join(', ')}`). Text after `&&` is a build error with the ternary to write,
`${n > 0 ? 'Open' : ''}`: where React shows nothing for `false`, a text binding shows the word.

A template is HTML, and not JSX. These are build errors too, each with the line to write:

| Written                          | Write                               | Code     |
| :------------------------------- | :---------------------------------- | :------- |
| `<Badge count=${n()} />`         | `${Badge({ count: n() })}`          | THANE009 |
| `<div class="spacer" />`         | `<div class="spacer"></div>`        | THANE009 |
| `<>…</>`                         | the elements, side by side          | THANE009 |
| `className=…`, `htmlFor=…`       | `class=…`, `for=…`                  | THANE006 |
| `onClick=${save}`                | `@click=${save}`                    | THANE006 |
| `style=${{ color: tone() }}`     | `` style=${`color: ${tone()}`} ``   | TS1360   |

A signal that may be missing (`const found = items().find(…)`, or a prop that may not be passed) is shown with
``when(found, (s) => html`…`)``, whose branch reads it while there is one; `found?.()` or `props.label?.()` in a
binding is a build error (THANE018, [Narrowing](directives/when.md#narrowing)).

A template given to a child component as a prop is a slot ([Slots](components.md#slots)). An `html` template
anywhere else in a `${…}`, such as an argument of your own function, would be a plain value, and is reported too
(THANE404). So is a template outside every template that is neither a component's own nor a `const` fragment, such
as what a function of your own returns (THANE403): markup that takes values is a component.

#### Fragments Shared Across Files

A module can export a fragment, `` export const Name = html`…` ``, for other modules' templates, which use it
wherever a fragment of their own goes. Its expressions belong to its own module: they read that module's
signals and functions, and it can mount that module's components.

```typescript
// pieces.ts
import { html, signal } from 'thane';

export const theme = signal('light');
export const Spinner = html`<span class="spinner"></span>`;
export const Badge = html`<b class=${theme()}>New</b>`;

// orders.ts
import { Spinner, Badge } from './pieces.js';

html`<h2>Orders ${Badge}</h2>${when(orders, html`<ul>…</ul>`, { loading: Spinner, failed: html`<p>Not loaded</p>` })}`;
```

A fragment without `${…}` (`Spinner`) is written out where it is used, like a fragment of the same file. One
with expressions (`Badge`) is compiled, in its module, into a template and the code that binds a copy of it;
each use mounts a copy, bound to the fragment's own signals, and releases it with the template around it. A
fragment no template uses is left out of a production bundle.

A fragment's type is `Fragment` (`import type { Fragment } from 'thane'`), and so is a child component call:
each goes where a template goes, and has nothing to read or call.

### `const` Required for Tagged Templates

The `html` and `css` tagged templates must be assigned to `const` variables or used directly in the return statement (lint rule THANE403):

<!-- fails: THANE403 -->
```typescript
// ❌ BAD
let tpl = html`<div>...</div>`;
```

```typescript
// ✅ GOOD
const tpl = html`<div>...</div>`;
```

### Markup the Browser Rebuilds

The compiler finds each bound node by its place in the template, as the browser's parser builds it. Markup the parser moves or rebuilds is a build error ([THANE009](lint-rules.md#thane009)): text or an element directly in a `<table>` or a `<tr>`, an `<a>` inside an `<a>`, a `<div>` or another block inside a `<p>`, anything but options in a `<select>`, a template that ends inside a tag, a quoted value or a comment, an end tag that ends no element, and an element that is not void closed with `/>` (`<div />` is read as `<div>`, so write `<div></div>`; `<input />` and the elements of an `<svg>` end with `/>`).

What a list, a `when()`, a fragment or a slot puts in an `<svg>` or a `<math>` is read as SVG or MathML, and what it puts in a `<foreignObject>` as HTML. A component's element is one of HTML, which an `<svg>` does not show: put the component in a `<foreignObject>`, or write the shape as a fragment.

```typescript
const marker = html`<circle r="2" />`;

html`<svg viewBox="0 0 100 20">${repeat(bars(), (bar, i) => html`<rect x=${i * 10} height=${bar} width="8" />`)}${marker}</svg>`;
```

### Names That Start With `_`

The binding code the compiler writes declares variables of its own, and each of their names starts with `_` (`_subs`, `_b3`). A template that reads a variable of yours under one of those names is a build error ([THANE012](lint-rules.md#thane012)): rename the variable.

### Expression Order

The `${…}` of a template are not first evaluated in the order they are written. The compiler binds the values that are one signal's call first, then the other expressions, then the conditionals, the lists, the event handlers and the child components. An expression should not rely on another having run before it.

---

## How It Works Under the Hood

1. **Build time:** The compiler parses the `html` literal and extracts all dynamic expressions.
2. **Static template:** The template string, with the signals' initial values and an empty comment on each side of every text binding, becomes a `<template>` element in the compiled output.
3. **Binding function:** The compiler generates a `__b(ctx, elements)` function. When the component mounts, the runtime clones the static template and passes the clone's elements to it, and the function:
   - Reaches every bound node by a path computed at build time (`elements[2].firstChild.nextSibling`), without searching the DOM and without ids
   - Creates signal subscriptions for each binding (text, attribute, style, or event), or, for a binding that calls a [function of another file](#functions-of-another-file), an effect that runs it
4. **Runtime:** When the component mounts, the binding function runs once. From then on, only signal subscriptions drive DOM updates — no diffing, no reconciliation.

← [Back to Docs](README.md)
