# Lint Rules

Thane includes 28 compile-time lint rules (THANE400–THANE418, THANE420–THANE424 and THANE427–THANE436; THANE401, THANE402, THANE406, THANE407, THANE410 and THANE416 are retired, and not used again) that catch patterns the compiler cannot process correctly, and ones that leave a page wrong when a request is slow or fails. These rules run during `thane dev` and `thane build` — errors prevent the build from completing, warnings are displayed but don't block. Three more codes are set and reported like theirs: THANE419 and THANE437 come from the build's type check, and THANE438 from a check that also reads the project's components and stylesheets.

The compiler reports a few more problems itself, while it compiles a template
([Template Errors](#template-errors)), or an async computed or an action
([Async Computed and Action Errors](#async-computed-and-action-errors)).
The three codes of the build itself are under [Build Errors](#build-errors).

The codes that are about what changes on a page (signals, bindings, props, conditionals, lists, async computeds and
actions) are also the failing examples of the numbered [Reactivity Rules](reactivity-rules.md), each next to the
form that builds.

A project sets the severity of any rule and of those three, or turns it off, with `lint` in `thane.config.json`:
`"lint": { "THANE405": "off" }` ([Lint Severities](cli.md#lint-severities)). What the compiler itself reports is
always an error: the [template errors](#template-errors), the
[errors of an async computed or an action](#async-computed-and-action-errors), THANE404 for a ternary, an `&&` or a
`.map()` of templates, and the [build errors](#build-errors). Any other code in `lint` stops the command with an error.

The rules read the app's own files. A package in `node_modules` is not checked, as it is not compiled either.

A rule runs on the files that hold what it is about. The two about a signal's value (THANE414 and THANE434) run on
every file, as a file may read a store's signal and import nothing from `thane`. The rules about a `computed()`, an
`effect()`, an `onMount`, an `action()`, a `mount()` or a promise run on every file that has one, a store module
included. The rules about a template (THANE403, 404, 405, 433) run on every file that holds one, so a module of
fragments, or of functions that return a template, is read as a component's file is; THANE413 runs on every file that
imports `thane` or `thane/router`. The other rules (THANE400, 408, 409, 412, 415, 417) are about components, and run on the files that define
one with `defineComponent()` or `definePage()`. The compiler and the type check read every file.

## How a Diagnostic Reads

Every lint rule and every error of the compiler is printed in one layout, the one `tsc` uses: the file, the line and
the column, the code and what is wrong on the first line, then what to write instead, then the address of the code's
entry on this page.

```text
src/pages/home.ts:12:5 - error THANE403: `header` holds an `html` template and is declared with `let`, so the compiler cannot read it at build time.
  fix: Declare it with `const`.
  docs: https://github.com/thanejs/thane/blob/master/docs/lint-rules.md#thane403
```

What is wrong and what to write instead are one sentence each, of at most 160 characters. They name what they are
about as the file writes it (`header`, `@click.prevnet`, `<div>`), and source text they quote is cut short with `…`.
Every entry below is under an anchor of its code's name, in lower case: `#thane403`.

Every mistake of a file is printed, and not the first alone: each component's, each attribute's and each `${…}`'s.
A diagnostic is printed once, by `thane build`, `thane dev` and [`thane check`](cli.md#thane-check), which reports
everything a build would without building. `thane check --json` gives each as one JSON object with the same parts:
`code`, `severity`, `file`, `line`, `column`, `message`, `fix` and `docs`.

## Summary

| Code     | Rule                                         | Severity |
| :------- | :------------------------------------------- | :------- |
| THANE400 | [no-default-export-component](#thane400)     | Error    |
| THANE403 | [require-const-tagged-templates](#thane403)  | Error    |
| THANE404 | [no-nested-html-tags](#thane404)             | Error    |
| THANE405 | [no-conditional-template-init](#thane405)    | Error    |
| THANE408 | [component-const-declaration](#thane408)     | Error    |
| THANE409 | [no-aliased-component-export](#thane409)     | Error    |
| THANE411 | [duplicate-mount-target](#thane411)          | Warning  |
| THANE412 | [single-return-object](#thane412)            | Error    |
| THANE413 | [no-aliased-thane-import](#thane413)         | Error    |
| THANE414 | [no-uncalled-signal](#thane414)              | Error    |
| THANE415 | [no-unknown-component-key](#thane415)        | Error    |
| THANE417 | [no-snapshot-in-template](#thane417)         | Error    |
| THANE418 | [no-write-in-computed](#thane418)            | Error    |
| THANE419 | [no-write-to-computed](#thane419)            | Error    |
| THANE420 | [unhandled-async-failure](#thane420)         | Error    |
| THANE421 | [unhandled-action-failure](#thane421)        | Error    |
| THANE422 | [stale-write-after-await](#thane422)         | Error    |
| THANE423 | [async-write-outside-action](#thane423)      | Error    |
| THANE424 | [fetch-without-signal](#thane424)            | Warning  |
| THANE427 | [plain-read-in-async-computed](#thane427)    | Error    |
| THANE428 | [no-returned-cleanup](#thane428)             | Error    |
| THANE429 | [async-computed-by-name](#thane429)          | Warning  |
| THANE430 | [optimistic-reads-its-computed](#thane430)   | Error    |
| THANE431 | [computed-reads-later-declaration](#thane431) | Error    |
| THANE432 | [no-signal-in-computed](#thane432)           | Error    |
| THANE433 | [value-as-text](#thane433)                   | Error    |
| THANE434 | [no-change-in-place](#thane434)              | Error    |
| THANE435 | [no-endless-effect](#thane435)               | Error    |
| THANE436 | [load-in-action](#thane436)                  | Error    |
| THANE437 | [no-dead-link](#thane437)                    | Error    |
| THANE438 | [component-selector](#thane438)              | Error, Warning |

---

<a id="thane400"></a>

## THANE400 — no-default-export-component

**Severity:** Error

Components must use **named exports**, not default exports. The compiler auto-derives the CSS selector from the export name. A page defined with `definePage()` is one too.

<!-- fails: THANE400 -->
```typescript
// ❌ BAD — default export, no name for the compiler
export default defineComponent(() => html`<div>Hello</div>`);
```

```typescript
// ✅ GOOD — named export, selector derived as "my-counter"
export const MyCounter = defineComponent(() => html`<div>Hello</div>`);
```

A component has one export, its name. A default export of a component that is already exported by name is
[THANE409](#thane409).

---

<a id="thane403"></a>

## THANE403 — require-const-tagged-templates

**Severity:** Error

`html` and `css` tagged templates must use `const` declarations. Using `let`/`var` makes values opaque to the compiler's template processing pipeline.

<!-- fails: THANE403 -->
```typescript
// ❌ BAD
let header = html`<header>Title</header>`;
var styles = css`
  :host {
    color: red;
  }
`;
```

```typescript
// ✅ GOOD
const header = html`<header>Title</header>`;
const styles = css`
  :host {
    color: red;
  }
`;
```

An `html` template is compiled where it is a component's template (what its setup returns, alone or as the
`template` of the object it returns), a fragment (the value of a `const`), or a part of another template. Anywhere
else it would be a value that the code reads: what a function of your own returns, a property, an element of an
array, an argument. A template is no value when the code runs, so the compiler would leave nothing of it, and the
page would show an empty place. It is reported, with the two things to write instead: a fragment, placed in a
template as `${name}`, for markup that is the same every time, and a component for markup that takes values.

<!-- fails: THANE403 -->
```typescript
// ❌ BAD — a function that returns a template
const badge = (label: string) => html`<b class="badge">${label}</b>`;
// ❌ BAD — a property
export const parts = { header: html`<h1>Orders</h1>` };
```

```typescript
// ✅ GOOD — a component takes the value, and a fragment is a const
export const Badge = defineComponent<{ label: string }>(({ props }) => html`<b class="badge">${props.label}</b>`);
export const Header = html`<h1>Orders</h1>`;
html`${Header}<p>${Badge({ label: 'New' })}</p>`;
```

The same is reported where a `${…}` of a template gives a template only when the code runs, which is known by its
type: a computed or a function that gives one of two fragments, a `when()` or a component call; a component made in
the setup; a fragment held by an object. The page would show an empty place there. Write the choice in the template,
with [`when()`](directives/when.md), and make a component of what takes values.

```typescript
const List = html`<p>The list</p>`;
const None = html`<p>Nothing here</p>`;

// ❌ BAD — `body()` and `panel()` are templates when the code runs, and the compiler has left nothing of them
export const Todos = defineComponent(() => {
  const body = computed(() => (todos().length > 0 ? List : None));
  const panel = () => when(open(), List);
  return html`<main>${body()}</main><aside>${panel()}</aside>`;
});
```

```typescript
const List = html`<p>The list</p>`;
const None = html`<p>Nothing here</p>`;

// ✅ GOOD — the template chooses
export const Todos = defineComponent(
  () => html`<main>${when(todos().length > 0, List, None)}</main><aside>${when(open(), List)}</aside>`,
);
```

A template inside another one is [THANE404](#thane404)'s to report, and a variable that is one of two templates
[THANE405](#thane405)'s.

---

<a id="thane404"></a>

## THANE404 — no-nested-html-tags

**Severity:** Error

An `html` template inside another is compiled where it is the whole `${…}` (it is inlined), an argument of a
directive (a `when()` branch, a `repeat()` row or its `empty` template), or the value of a child component's prop
(a slot, see [Slots](components.md#slots)). Anywhere else, such as an argument of your own function or an
attribute's value, it would be a plain value, and it is reported. An attribute takes text: a template written as
its value (``title=${html`<b>New</b>`}``) is reported with that fix, and the type check says the same (`TS1360`).

<!-- fails: THANE404 -->
```typescript
// ❌ BAD — a template passed to a function
html`<div>${wrap(html`<p>Open</p>`)}</div>`;
```

```typescript
// ✅ GOOD — a whole ${…} is inlined, like a const fragment
html`<div>${html`<span>nested</span>`}</div>`;
```

JavaScript's own control flow of templates is reported under this code too, by the compiler: a template has one
conditional, `when()`, and one list, `repeat()`. The message is the line to write, built from the expression as it
is written.

<!-- fails: THANE404 -->
```typescript
// ❌ BAD — a ternary. fix: Write `${when(open(), html`<p>Open</p>`, html`<p>Closed</p>`)}`.
html`<div>${open() ? html`<p>Open</p>` : html`<p>Closed</p>`}</div>`;
// ❌ BAD — an &&. fix: Write `${when(error(), html`<p>${error()}</p>`)}`.
html`<div>${error() && html`<p>${error()}</p>`}</div>`;
// ❌ BAD — a .map(). fix: Write `${repeat(items(), (item) => html`<li>${item.name}</li>`)}`.
html`<ul>${items().map((item) => html`<li>${item.name}</li>`)}</ul>`;
```

```typescript
// ✅ GOOD
html`<div>${when(open(), html`<p>Open</p>`, html`<p>Closed</p>`)}</div>`;
html`<div>${when(error(), html`<p>${error()}</p>`)}</div>`;
html`<ul>${repeat(items(), (item) => html`<li>${item.name}</li>`)}</ul>`;
```

A branch that shows nothing (`null`, `undefined`, `false`, `''`) is left out, a chain of ternaries becomes a
`when()` in the else-branch of another, and text beside a template becomes the template that shows it:
``open() ? html`<b>on</b>` : 'off'`` is written ``when(open(), html`<b>on</b>`, html`off`)``. A ternary of text is
a value, and is not reported: `${n > 0 ? 'Positive' : 'None'}` is a text binding. A `.map()` of text is not
reported under this code either: it is an array, which the type check refuses in content (`TS1360`), so join it,
`${names().map(label).join(', ')}`. A line too long for a message has its templates cut short.

Text written after `&&` in content is reported too. While its left side is not truthy the binding shows that left
side, which is the text `false`, or `0` for a count, where React shows nothing. The fix is the ternary. In an
attribute's value an `&&` is a value like any other.

<!-- fails: THANE404 -->
```typescript
// ❌ BAD — shows `false` while nothing is left. fix: Write `${left() > 0 ? 'In stock' : ''}`.
html`<p>${left() > 0 && 'In stock'}</p>`;
```

```typescript
// ✅ GOOD
html`<p>${left() > 0 ? 'In stock' : ''}</p>`;
```

---

<a id="thane405"></a>

## THANE405 — no-conditional-template-init

**Severity:** Error

Variables holding `html`/`css` templates must not use conditional or logical initializers. The compiler cannot
determine which branch is taken at build time, so the page would show neither.

<!-- fails: THANE405 -->
```typescript
// ❌ BAD — ternary
const panel = isAdmin ? html`<div>Admin</div>` : html`<div>User</div>`;

// ❌ BAD — logical AND
const content = show && html`<div>Content</div>`;
```

```typescript
// ✅ GOOD — the template chooses, with when()
html`<div>${when(isAdmin(), html`<p>Admin</p>`, html`<p>User</p>`)}</div>`;
```

A stylesheet chosen the same way is reported with a fix of its own, since a stylesheet has no `when()`: write one
stylesheet with both sets of rules, and choose on the element with `class:name=${condition}`.

<!-- fails: THANE405 -->
```typescript
// ❌ BAD
const styles = compact ? css`.card { padding: 4px; }` : css`.card { padding: 16px; }`;
```

```typescript
// ✅ GOOD — both sets of rules, and the element says which applies
const styles = css`
  .card { padding: 16px; }
  .card.compact { padding: 4px; }
`;
html`<div class="card" class:compact=${compact()}>…</div>`;
```

---

<a id="thane408"></a>

## THANE408 — component-const-declaration

**Severity:** Error

Components must be declared with `const`, and so must pages (`definePage()`). Using `let` or `var` allows reassignment, which breaks the compiler's static analysis and can cause selector collisions.

<!-- fails: THANE408 -->
```typescript
// ❌ BAD
export let MyCounter = defineComponent(() => html`<p>0</p>`);
export var MyTimer = defineComponent(() => html`<p>0:00</p>`);
```

```typescript
// ✅ GOOD
export const MyCounter = defineComponent(() => html`<p>0</p>`);
```

The call is the whole value of the declaration: that is the one place where the compiler turns it into the
component's code. A `defineComponent()` or `definePage()` call anywhere else, as a property, an argument, one side of
a ternary, what a function returns, a member of a class, or in parentheses or under an `as`, would stay the call it
is written as, which throws when it runs. It is reported where it stands:

<!-- fails: THANE408 -->
```typescript
// ❌ BAD — a property, an argument, what a function returns
export const pages = { Home: defineComponent(() => html`<h1>Home</h1>`) };
export const Card = logged(defineComponent(() => html`<p>Card</p>`));
export const makeRow = () => defineComponent(() => html`<li>Row</li>`);
```

```typescript
// ✅ GOOD — each component declared on its own, and used by its name
export const Home = defineComponent(() => html`<h1>Home</h1>`);
export const pages = { Home };
```

---

<a id="thane409"></a>

## THANE409 — no-aliased-component-export

**Severity:** Error

A component is exported where it is declared, under the name it is declared under, and so is a page
(`definePage()`). The compiler derives the selector from that name, so an export under another name, or a
separate `export { … }` of a local component, would name it differently from its selector. A default export of
it is a second name that nothing reads: an import names the component, and a route's loader picks its page by
name. A selector written in the call is a second name as well: `defineComponent` takes none, and the message
gives the name that derives the selector that was written.

<!-- fails: THANE409 -->
```typescript
// ❌ BAD — aliased export
const _Internal = defineComponent(() => html`<p>0</p>`);
export { _Internal as MyCounter };
```

<!-- fails: THANE409 -->
```typescript
// ❌ BAD — a second, default export of a component that has a name
export const MyCounter = defineComponent(() => html`<p>0</p>`);
export default MyCounter;
```

<!-- fails: THANE409 -->
```typescript
// ❌ BAD — a selector written in the call: the selector is `my-counter`, from the name
export const MyCounter = defineComponent('ui-counter', () => html`<p>0</p>`);
```

```typescript
// ✅ GOOD — direct named export
export const MyCounter = defineComponent(() => html`<p>0</p>`);
```

```typescript
// ✅ GOOD — the name that derives the selector `ui-counter`
export const UiCounter = defineComponent(() => html`<p>0</p>`);
```

```typescript
// ✅ GOOD — a re-export of a component declared in another file (a barrel)
export { MyCounter } from './counter.js';
```

---

<a id="thane411"></a>

## THANE411 — duplicate-mount-target

**Severity:** Warning

Detects multiple `mount()` calls targeting the same element or using the same default target (`document.body`). Duplicate mounts cause binding collisions.

<!-- fails: THANE411 -->
```typescript
// ❌ BAD — two default mounts (both target document.body)
mount(App);
mount(Other);

// ❌ BAD — same explicit target
const el = document.getElementById('root')!;
mount(App, { target: el });
mount(Other, { target: el });
```

```typescript
// ✅ GOOD — different targets
mount(App, { target: document.getElementById('app')! });
mount(Nav, { target: document.getElementById('nav')! });
```

The calls of one function, or of the module itself, are compared with each other, by the target as it is written. A
`const` that is looked up in the document, `const app = document.getElementById('app')`, is compared by what it is
looked up by.
A call whose options are not written in it (`mount(App, options)`) has a target the rule cannot read, and is not
compared.

---

<a id="thane412"></a>

## THANE412 — single-return-object

**Severity:** Error

A component's setup function returns **once**: one object, or one template alone. The compiler builds one static template per component, from the last return, so an earlier `return` would render the same template and lose its own hooks and styles, or, for a template alone, render nothing. Returns inside nested functions (callbacks, helpers) are not counted.

It reads the template where the `return` writes it, in the call's own setup. A setup that returns a name (`return view`), a call (`() => makeView()`) or a choice of templates (`ready() ? a : b`) gives it nothing to build, so that is the same error. `return { template }`, with `` const template = html`…` `` in the setup, is read.

<!-- fails: THANE412 -->
```typescript
// ❌ BAD — an early return with its own template
export const Card = defineComponent(() => {
  const ready = signal(false);
  if (!ready()) return html`<p>Loading…</p>`;
  return html`<p>Ready</p>`;
});
```

```typescript
// ✅ GOOD — one return; the template chooses
export const Card = defineComponent(() => {
  const ready = signal(false);
  return html`${when(ready(), html`<p>Ready</p>`, html`<p>Loading…</p>`)}`;
});
```

---

<a id="thane413"></a>

## THANE413 — no-aliased-thane-import

**Severity:** Error

The compiler finds the template markers (`html`, `css`, `when`, `repeat`), `ref`, `defineComponent` and `definePage` by their names, and so `defineRoutes` of `thane/router`. Import them under those names: a renamed import, or one read through a namespace import, is never compiled, and the routes of such a table get no types and no pages of their own.

<!-- fails: THANE413 -->
```typescript
// ❌ BAD — renamed: h`…` is not compiled
import { defineComponent, html as h } from 'thane';

// ❌ BAD — read through a namespace import
import * as thane from 'thane';
export const App = thane.defineComponent(() => thane.html`<p>Hi</p>`);
```

```typescript
// ✅ GOOD — imported under their own names
import { defineComponent, html } from 'thane';
export const App = defineComponent(() => html`<p>Hi</p>`);
```

---

<a id="thane414"></a>

## THANE414 — no-uncalled-signal

**Severity:** Error

A signal in a template is read by calling it. Without the call the template gets the signal function itself: in
content and attributes that shows the function's source code, in an event slot the signal is called with the
event and set to it, and `when()` and `repeat()` would get a function, which is always truthy and lists nothing.

<!-- fails: THANE414 -->
```typescript
const theme = signal('light');
const query = signal('');
const open = signal(false);

// ❌ BAD
html`<p class=${theme}>${query}</p>`;
html`<input @input=${query} />`;
html`${when(open, html`<p>…</p>`)}`;
```

```typescript
const theme = signal('light');
const query = signal('');
const open = signal(false);

// ✅ GOOD
html`<p class=${theme()}>${query()}</p>`;
html`<input @input=${(e) => query(e.currentTarget.value)} />`;
html`${when(open(), html`<p>…</p>`)}`;
```

It reports every signal, whatever it comes from: a name the file declares as `signal(…)` or `computed(…)`, and what
the build's type check knows for one, which is a store's signal, a member of an object (`cart.count`) and a signal
prop (`props.count`). A row's parameter or a local of the same name is not the signal.

```text
src/pages/cart.ts:9:14 - error THANE414: `${cart.count}` is the signal `cart.count` itself, a function, and not its value.
  fix: Call it: `${cart.count()}`.
  docs: https://github.com/thanejs/thane/blob/master/docs/lint-rules.md#thane414
```

Each is reported once. TypeScript has an error of its own for a function where a template takes a value
(`TS1360: Type 'Signal<number>' does not satisfy the expected type 'ThaneContent'`), which names neither the mistake
nor the call that mends it: the type check reports THANE414 in its place. A signal as the handler of an event
type-checks, since a signal is a function, so the lint rule reports that one. With
[`lint`](cli.md#lint-severities) set to `"off"` for the code, the type errors are left as TypeScript words them.

Not reported, because the template takes the signal itself there:

- a two-way binding, `bind:value=${name}`;
- a child's prop, `Badge({ count })`, for a child that calls it;
- ``when(found, (item) => html`…`)`` and ``when(props.label, html`…`)``, for a signal that may be missing: the
  condition is whether there is one ([THANE018](#thane018));
- `when(user, …)`, for an async computed: `when()` shows what it has to show
  ([An Async Computed](directives/when.md#an-async-computed)). Anywhere else an async computed is a signal like
  any other: `${user}` and `repeat(user, …)` are reported.

A `${…}` alone in a tag is the place of an element ref, and anything else there is [THANE016](#thane016).

Three places outside a template take any value, so a signal without its call passes the type check there too, in a
handler and in a store as well as in a component. Each is reported, for what is known to be a signal:

- a condition: `if (open)`, `!open`, `open && …`, `open ? … : …`. A signal is always truthy. One that may be missing,
  `if (props.label)`, is asked whether it is there, and is not reported;
- a text: `` `/api?q=${query}` `` and `'Q: ' + query` hold the source code of the signal's function;
- `JSON.stringify({ name })`, which leaves out a function, so the request is sent without the name.

<!-- fails: THANE414 -->
```typescript
// ❌ BAD — it always closes, the address holds a function's source, and the body is {}
const open = signal(false);
const name = signal('Ada');

export const toggle = () => {
  if (open) open(false);
  else open(true);
};
export const url = computed(() => `/api/users?name=${name}`);
export const body = () => JSON.stringify({ name });
```

```typescript
// ✅ GOOD
const open = signal(false);
const name = signal('Ada');

export const toggle = () => {
  if (open()) open(false);
  else open(true);
};
export const url = computed(() => `/api/users?name=${name()}`);
export const body = () => JSON.stringify({ name: name() });
```

---

<a id="thane415"></a>

## THANE415 — no-unknown-component-key

**Severity:** Error

A setup function returns `template`, `styles`, `onMount` and `onDestroy`, and nothing reads any other key. TypeScript
does not report one (an object literal returned from a callback gets no excess-property check), so a misspelled
hook would never run. The fix names the key it is close to.

<!-- fails: THANE415 -->
```typescript
// ❌ BAD — `onMoun` is not a key a component's setup returns, so nothing reads it. fix: Write `onMount`.
export const Chart = defineComponent(() => {
  return { template: html`<canvas></canvas>`, onMoun: () => start() };
});
```

```typescript
// ✅ GOOD
export const Chart = defineComponent(() => {
  return { template: html`<canvas></canvas>`, onMount: () => start() };
});
```

---

<a id="thane417"></a>

## THANE417 — no-snapshot-in-template

**Severity:** Error

A setup runs once. A variable it fills from a signal holds the value the signal had then, so a template that shows
the variable never changes. A prop is the same: it follows the parent's signal where it is read
([Props That Read a Signal](components.md#props-that-read-a-signal)), and a variable holds what it was.

<!-- fails: THANE417 -->
```typescript
// ❌ BAD — each variable is read once in setup, and the template shows what it was then
export const Profile = defineComponent<{ label: string }>(({ props }) => {
  const count = signal(0);
  const double = count() * 2;
  const { name } = user(); // `user` is a signal of a store
  const label = props.label;
  const shout = () => label.toUpperCase();
  return html`<p title=${shout()}>${name} ${double}</p>`;
});
```

```typescript
// ✅ GOOD — read where the template shows it, or in a `computed` or a function, which read it each time
export const Profile = defineComponent<{ label: string }>(({ props }) => {
  const count = signal(0);
  const double = computed(() => count() * 2);
  const shout = () => props.label.toUpperCase();
  return html`<p title=${shout()}>${user().name} ${double()}</p>`;
});
```

It reports where a template reads such a variable as a value: in text, in an attribute, as the condition of
`when()`, the list of `repeat()` or a child's prop, and inside a function or a `computed` of the file that the
template calls. The variable is a `const` or a `let` of a setup or of the module whose initialiser reads:

- a signal: `count()`, a store's `user()`, a signal prop that is called (`props.count()`), or a function of the file that
  gives what it reads of one: `const total = () => rows().length`, then `const shown = total()`;
- a prop: `props.label`, `const { label } = props`, or `({ props: { label } })` in the setup's parameter;
- another such variable (`const next = double + 1`).

It also reports, in a setup, what holds a value read once where a `linked` signal follows it
([SG-4](reactivity-rules.md#sg-4)): a `signal()` whose first value reads a signal, `signal(form().email)`, and an
effect whose one statement copies a value read from a signal into a signal of the setup,
`effect(() => name(user()?.name ?? ''))`. The fix is `linked(() => form().email)`, which follows it and can still
be written; `signal(untrack(() => form().email))` says that once is meant.

A computed, a `linked` signal and an effect run again when a signal they read changes, and a variable that was filled
once is none. One that works with such a variable never runs for it, and is reported at the variable. So is a `let` of
the setup that a handler changes and the template shows: nothing tells the template that it changed.

<!-- fails: THANE417 -->
```typescript
// ❌ BAD — `next` stays at what `first` was, and the page at 0 clicks
export const Queue = defineComponent(() => {
  const first = todos()[0]?.id ?? 0;
  const next = computed(() => first + 1);
  let clicks = 0;
  return html`<button @click=${() => { clicks++; }}>${clicks} clicks, then ${next()}</button>`;
});
```

```typescript
// ✅ GOOD — the value that follows is a computed, and what changes is a signal
export const Queue = defineComponent(() => {
  const first = computed(() => todos()[0]?.id ?? 0);
  const next = computed(() => first() + 1);
  const clicks = signal(0);
  return html`<button @click=${clicks(clicks() + 1)}>${clicks()} clicks, then ${next()}</button>`;
});
```

Not reported:

- a variable that is itself a signal, a computed, a function or a template (`const draft = signal(0)`);
- a signal whose first value is a prop (`signal(props.initial)`), a signal made by the module, or in a function
  the setup makes;
- an effect that reads the signal it writes ([THANE435](#thane435)), does more than one thing, writes in a condition, or
  writes a signal the setup did not make;
- a computed that reads the same signal again beside the variable, which measures against what it was:
  `const start = todos().length` and `computed(() => todos().length - start)`;
- a signal or a function that the variable holds, called in the template (`form.name()`);
- what an event handler reads, and a function handed to a child (`onPick: () => pick(id)`), which run later;
- a value read once on purpose, which is written with [`untrack()`](signals.md#untrack):

```typescript
const count = signal(0);
const initial = untrack(() => count()); // the count as the component was created

html`<p>Started at ${initial}, now ${count()}</p>`;
```

A store's signal is known by its type, and so is which prop is a value and which is a signal or a function handed
on ([Signals, Functions and Their Types](templates.md#signals-functions-and-their-types)). A prop typed `any` counts
as a value: give it its type, or read it where the template shows it.

---

<a id="thane418"></a>

## THANE418 — no-write-in-computed

**Severity:** Error

A computed works out a value from the signals it reads. A signal written while it does so is a change that a read
causes: it happens whenever something reads the computed, as often and in whatever order that is.

<!-- fails: THANE418 -->
```typescript
// ❌ BAD — reading `double` writes `last`
const count = signal(0);
const last = signal(0);
const double = computed(() => {
  last(count());
  return count() * 2;
});
```

```typescript
// ✅ GOOD — what was written is a computed of its own, and a side effect is an effect's
const count = signal(0);
const double = computed(() => count() * 2);
const last = computed(() => count());

effect(() => {
  localStorage.setItem('count', String(count()));
});
```

It reports a signal called with an argument in the function `computed()` is given, there or by its name
(`computed(total)`), and in a function that one gives to a call, which is read as a callback that runs there (`items().forEach((item) => seen(item.id))`,
`register(() => picked(id()))`), in every file of the build: a computed of a store module is
checked like a component's. The signal is one the file declares with `signal()`, a store's, or a signal prop: the
last two are known by their types
([Signals, Functions and Their Types](templates.md#signals-functions-and-their-types)).

It also follows a function that the computed calls, one call deep: a function declaration, what a `const` holds, or
a member (`cart.touch()`), in the same file or in another of the app's. A write in its body, or in a callback it hands
to a method of an array, `untrack()` or `batch()`, is reported at the call:

<!-- fails: THANE418 -->
```typescript
// ❌ BAD — reading `next` writes `count`, through `bump`
const count = signal(0);
const bump = () => count(count() + 1);
const next = computed(() => bump());
```

```text
`bump()` writes `count` inside the computed `next`, which only works out its value.
```

Not reported:

- a function the computed makes and puts in its value, which writes when it is called
  (`computed(() => ({ label: name(), pick: () => picked(id()) }))`);
- a write in an `effect()`, an event handler or a setup;
- in a function the computed calls: a write in a function that one makes or schedules (`setTimeout`), a function
  that one calls in turn, and an `async` function, a `let`, a parameter or a function of a package.

The build does not see a write that it does not follow, such as one that is made two calls deep. A development build (`thane dev`, and `thane build` without `--prod`) reports it as it runs: the write throws, and
the computed gives that error the way it gives any error of its function, to whatever reads it, or as a reported
error when only a binding follows it ([Computed Signals](signals.md#computed-signals)). The error names the
computed by its function, and by the component whose setup created it:

```text
[thane] A signal is written while the computed `() => record(count()) * 2` of the component `price-tag` works out its value. A computed only reads signals: make what is written a computed of its own, or write it in the handler or action that makes the change.
```

A production build has no such check.

The function [`linked()`](signals.md#linked-signals) is given works out a value in the same way, and is held to the
same. A write in it is reported:

<!-- fails: THANE418 -->
```typescript
// ❌ BAD — working out the name writes `edited`
const edited = signal(false);
const name = linked(() => {
  edited(false);
  return user().name;
});
```

```text
`edited(false)` writes a signal inside the linked signal `name`, which only works out its value.
```

A write that a function it calls makes throws in a development build, from `linked()` when the signal is created, and
as a reported error when one of its sources changes.

---

<a id="thane419"></a>

## THANE419 — no-write-to-computed

**Severity:** Error

A computed is worked out from the signals it reads. It has no value of its own to set, so a call with an argument
writes nothing: the computed is still what its function gives.

```typescript
// ❌ BAD — `doubled` is still `count() * 2`
const count = signal(1);
const doubled = computed(() => count() * 2);

doubled(10);
```

```typescript
// ✅ GOOD — write the signal the computed reads
const count = signal(1);
const doubled = computed(() => count() * 2);

count(5);
```

It is reported by the build's type check, in every file the check reads, in place of the type error TypeScript has
for the call (`TS2554: Expected 0 arguments, but got 1`), which says nothing of signals. It fails the build with
[`--no-strict-type-check`](cli.md#thane-build) too. The fix names the signals the computed
reads, where the computed is declared with `computed()` in the project:

```text
src/pages/cart.ts:14:3 - error THANE419: `doubled` is a computed and cannot be written.
  fix: Write the signal it reads (`count`) instead.
  docs: https://github.com/thanejs/thane/blob/master/docs/lint-rules.md#thane419
```

A read-only signal that is no computed, such as a `ReadonlySignal` a store exposes or a parent passes as a prop, is
reported the same way: write the signal behind it where that one is declared, or call what its owner exports to
change it ([Read-Only Signals](signals.md#read-only-signals)).

[`lint`](cli.md#lint-severities) sets its severity like a rule's, in a build and in
[`thane check`](cli.md#thane-check): `"warning"` lets the build go on and the check pass, and `"off"` leaves the
type error as TypeScript words it, which fails a check and a build as every type error does.

An async computed is a computed, and a write to one is reported the same way
([AS-5](reactivity-rules.md#as-5)): to load it again, write a signal it reads, or call its `reload()`.

---

<a id="thane420"></a>

## THANE420 — unhandled-async-failure

**Severity:** Error

A load can fail. A page that shows only what an async computed loaded then stays as it was: empty or on its loading
text when the first load fails, on the old value when a reload does. The build refuses an async computed that a
template shows while nothing shows that it failed ([AS-8](reactivity-rules.md#as-8)), and one that is read again
with a `failed` template for all its failures.

<!-- fails: THANE420 -->
```typescript
// ❌ BAD — when the request fails, the page is empty and says nothing
const user = computed(async (signal) => api.user(id(), signal));

export const Profile = defineComponent(
  () => html`${when(user, (u) => html`<h1>${u.name}</h1>`, { loading: html`<p>Loading…</p>` })}`,
);
```

```typescript
// ✅ GOOD — a `failed` template
const user = computed(async (signal) => api.user(id(), signal));

export const Profile = defineComponent(
  () => html`
    ${when(user, (u) => html`<h1>${u.name}</h1>`, {
      loading: html`<p>Loading…</p>`,
      failed: html`<p>Not loaded <button @click=${user.reload()}>Try again</button></p>`,
    })}
  `,
);
```

```typescript
// ✅ GOOD — its error() is read
const user = computed(async (signal) => api.user(id(), signal));

export const Profile = defineComponent(
  () => html`
    <h1>${user()?.name}</h1>
    ${when(user.error(), html`<p>Not loaded</p>`)}
  `,
);
```

```text
src/pages/profile.ts:6:7 - error THANE420: `user` is shown in a template, and nothing shows that it failed: no `failed` template, and no read of `user.error()`.
  fix: Give its `when()` one, `when(user, ready, { loading, failed })`, or show `user.error()`.
  docs: https://github.com/thanejs/thane/blob/master/docs/lint-rules.md#thane420
```

It is reported where the async computed is declared, `const user = computed(async …)`, when an `html` template
names it (reads it, reads its `loading()`, or gives it to `when()`) and nothing in the build does one of these
with it:

- gives it to a `when()` with a `failed` template ([AS-7](reactivity-rules.md#as-7));
- reads its `error`, in a template or anywhere else (`effect(() => report(user.error()))`);
- waits for it with `await user.load()`, which rejects with what its run threw: another async computed that does
  so fails with it ([AS-6](reactivity-rules.md#as-6)), and is checked itself.

The build looks at every file it reads: a store's async computed that a page shows is reported in the store, and a
`failed` template on any page is enough for it. One that is shown through a computed or a function of the file it is
declared in, `const rows = computed(() => user()?.rows ?? [])` and `${rows().length}`, is shown too.

**One that is read again.** `user.reload()`, and the reload that follows an action's `user.optimistic()`, read
what is on screen once more. When that fails, what loaded stays, and the `failed` template does not show: it is
for a value there is none for ([An Async Computed](directives/when.md#an-async-computed)). So a computed that is
read again has its `error()` read outside that template too:

<!-- fails: THANE420 -->
```typescript
// ❌ BAD — a refresh that fails changes nothing on the page
const user = computed(async (signal) => api.user(id(), signal));

export const Profile = defineComponent(
  () => html`
    ${when(user, (u) => html`<h1>${u.name}</h1>`, { failed: html`<p>Not loaded</p>` })}
    <button @click=${user.reload()}>Refresh</button>
  `,
);
```

```typescript
// ✅ GOOD — the failure of the latest run, whichever it was
const user = computed(async (signal) => api.user(id(), signal));

export const Profile = defineComponent(
  () => html`
    ${when(user, (u) => html`<h1>${u.name}</h1>`, { failed: html`<p>Not loaded</p>` })}
    <button @click=${user.reload()}>Refresh</button>
    ${when(user.error(), (error) => html`<p>${error.message}</p>`)}
  `,
);
```

```text
src/pages/profile.ts:6:7 - error THANE420: `user` is read again while it is shown, and a read that fails then keeps what loaded on screen: nothing says that it failed.
  fix: Show `user.error()` outside the `failed` template: `${when(user.error(), (error) => html`<p>${error.message}</p>`)}`.
  docs: https://github.com/thanejs/thane/blob/master/docs/lint-rules.md#thane420
```

A `reload()` in the `failed` template itself is a retry of a load that gave nothing, and is no second read. A
`when()` that shows loading on every run, `when(user.loading(), A, when(user, ready, { failed }))`, shows `failed`
for every failure, and asks for nothing more.

Not reported:

- an async computed that no template shows;
- one that is handed on, as a prop, as an argument of a function or in an object: what receives it may show the
  failure, and the build does not follow it there;
- one that catches its own failures and gives them as a part of its value. Every `await` is in the `try` block of a
  `try` whose `catch` returns something that says so, or is followed by such a `return`. A `catch` that gives
  nothing, `undefined`, `null`, `''` or `[]`, is reported: the page then shows a failure as if there were nothing to
  show;
- one with a `failed` template that throws the failure of its first load and gives a later one in its value:
  `catch (error) { if (!last) throw error; return { ...last, problem: String(error) }; }`.

```typescript
// ✅ GOOD — it never fails: a failure is a value the page shows
const user = computed(async (signal) => {
  try {
    return { name: (await api.user(id(), signal)).name, problem: '' };
  } catch (error) {
    return { name: '', problem: String(error) };
  }
});

export const Profile = defineComponent(
  () => html`
    <h1>${user()?.name}</h1>
    <p>${user()?.problem}</p>
  `,
);
```

---

<a id="thane421"></a>

## THANE421 — unhandled-action-failure

**Severity:** Error

A call of an action never rejects: what its function threw is in the action's `error()`, and nowhere else
([AC-1](reactivity-rules.md#ac-1)). An action whose `error()` nothing reads fails with nothing on the page, so
the build refuses it ([AC-4](reactivity-rules.md#ac-4)).

<!-- fails: THANE421 -->
```typescript
// ❌ BAD — a save that fails looks like one that worked
const name = signal('Ada');
const save = action(async () => {
  await api.rename(name());
});

export const Profile = defineComponent(
  () => html`<input bind:value=${name} /> <button @click=${save()} disabled=${save.pending()}>Save</button>`,
);
```

```typescript
// ✅ GOOD — its error() is shown where the action is called
const name = signal('Ada');
const save = action(async () => {
  await api.rename(name());
});

export const Profile = defineComponent(
  () => html`
    <input bind:value=${name} /> <button @click=${save()} disabled=${save.pending()}>Save</button>
    ${when(save.error(), html`<p>Not saved</p>`)}
  `,
);
```

```text
src/pages/profile.ts:6:7 - error THANE421: `save` is an action whose `error()` nothing reads, so a call of it that fails shows nothing.
  fix: Show it where the action is called: `${when(save.error(), html`<p>Not saved</p>`)}`.
  docs: https://github.com/thanejs/thane/blob/master/docs/lint-rules.md#thane421
```

It is reported where the action is declared, `const save = action(…)`, and called, `@click=${save()}` or `@click=${save}`,
when no file of the build reads its `error`: in a template, in an `effect()` that reports it, or after a call
(`if (!(await save())) toast(save.error())`).

An action that is handed on, as a prop, as an argument of a function or in an object, is not reported: what
receives it may read the error, and the build does not follow it there.

An action that catches its own failures is not reported either, as nothing reaches its `error()`: its function is
written in the call with a body in braces, waits at least once, and every `await` of its own is in the `try` block
of a `try` whose `catch` and `finally` have no `throw`. A value it returns is awaited there (`return await
api.save()`), as a promise returned from a `try` rejects after the function has left it, or is written as text, a
number, `true`, `false`, `null`, `undefined`, an object or an array, anywhere.

```typescript
// ✅ GOOD — the failure is caught, and shown through a signal of its own
const status = signal('');
const save = action(async () => {
  try {
    await api.rename(name());
    status('Saved');
  } catch {
    status('Not saved');
  }
});
```

Nor is one whose `catch` tells what it caught and then throws it on, which gives up an
[`optimistic()`](api-reference.md#actions) choice: `catch (error) { status(String(error)); throw error; }`.

Any other `catch` that throws, a `finally` that throws, a `try` with no `catch`, and an `await` before the `try` or in
the `catch` leave a failure that reaches `error()`, and the action is held to the rule. So is one whose `catch` does
nothing but write to the console, which nobody at the page reads. A `catch` with nothing in it says that the failure
does not matter, and is left alone. A function that the `catch`
calls, and code before the `try` that throws without waiting, are not looked into.

A call of another action of the file never rejects, so an action may wait for one outside its `try`: what that
one threw is in its own `error()`, and the rule asks about it where it is declared. The same goes for an `async`
function of the file, declared with `const` or `function`, that catches its own failures in this way.

```typescript
// ✅ GOOD — save catches its own failure, and reload's is reload's
const reload = action(async () => {
  try {
    rows(await api.rows());
  } catch {
    status('Not loaded');
  }
});
const save = action(async () => {
  try {
    await api.rename(name());
  } catch {
    status('Not saved');
    return;
  }
  await reload();
});
```

**A `catch` around the call.** As the call never rejects, a `try` around it catches nothing: the `catch` never runs, and
what follows the call runs when it failed as well. The same goes for `save().catch(…)`. It is reported in every file,
whoever shows the action's `error()`. The call gives `true` when it worked:

<!-- fails: THANE421 -->
```typescript
// ❌ BAD — says "Saved" when the save failed
const status = signal('');
const save = action(async () => {
  await api.rename(name());
});

const submit = async () => {
  try {
    await save();
    location.hash = 'saved';
  } catch {
    location.hash = 'not-saved';
  }
};
export const Profile = defineComponent(
  () => html`<button @click=${submit}>Save</button> ${when(save.error(), html`<p>Not saved</p>`)}`,
);
```

```typescript
// ✅ GOOD
const save = action(async () => {
  await api.rename(name());
});

const submit = async () => {
  location.hash = (await save()) ? 'saved' : 'not-saved';
};
export const Profile = defineComponent(
  () => html`<button @click=${submit}>Save</button> ${when(save.error(), html`<p>Not saved</p>`)}`,
);
```

```text
src/pages/profile.ts:9:11 - error THANE421: `save()` never rejects, so this `catch` never runs, and what is after the call runs when it failed too.
  fix: Ask what it gives, `true` when it worked, `if (await save(…)) … else …`, and show `save.error()`, which holds what it threw.
  docs: https://github.com/thanejs/thane/blob/master/docs/lint-rules.md#thane421
```

A `try` that holds something else that may throw before the call, a `JSON.parse()` or another `await`, is not reported.

---

<a id="thane422"></a>

## THANE422 — stale-write-after-await

**Severity:** Error

What a function read from a signal before an `await` is the value of then. While it waits, anything else may write
the signal, and a write that is worked out from the old value puts that change back as if it had not happened
([AC-5](reactivity-rules.md#ac-5)).

<!-- fails: THANE422 -->
```typescript
// ❌ BAD — two clicks, one after the other, both read 0 and both write 1
const count = signal(0);

export const like = action(async () => {
  const n = count();
  await api.like();
  count(n + 1);
});
```

```typescript
// ✅ GOOD — the signal is read where it is written
const count = signal(0);

export const like = action(async () => {
  await api.like();
  count(count() + 1);
});
```

```text
src/stores/likes.ts:9:3 - error THANE422: `count(n + 1)` writes `count` from `n`, which was read before the `await`: a change made while it waited is lost.
  fix: Read the signal again after the `await`, in the write: `count(count() + 1)`.
  docs: https://github.com/thanejs/thane/blob/master/docs/lint-rules.md#thane422
```

The fix is the write as the file makes it, with the signal read in the place of the `const`: `text(before + x)`
gives `text(text() + x)`. For a name taken out of the value (`const [first, ...rest] = items()`), and for a write
that holds an `await` itself, it says which signal to read again in the place of which name.

An undo has a fix of its own. `const before = items()`, and `items(before)` in the `catch` of a save, takes back every
change that was made while the save waited, and not the action's own alone: undo that one, on what the signal holds by
then (`items(items().filter((item) => item !== added))`), or show the change with
[`optimistic()`](reactivity-rules.md#ac-2), which undoes itself.

It reports a signal called with an argument that names a `const` of the same function, where that `const` was read
from the same signal and an `await` (or a `for await`) comes between the two. It looks at every `async` function
of the build, the function of an action included. The signal is one the file declares with `signal()`, a store's,
or a signal prop: the last two are known by their types
([Signals, Functions and Their Types](templates.md#signals-functions-and-their-types)).

Not reported:

- a value read from one signal and written to another (`const sent = draft(); await api.save(sent); saved(sent)`):
  what was sent is what was saved;
- a value written back that is what was sent, `const next = name(); await api.save(next); name(next)`;
- a read and a write with no `await` between them;
- what a function written inside the `async` function does.

---

<a id="thane423"></a>

## THANE423 — async-write-outside-action

**Severity:** Error

A signal that is written by hand when a promise settles is written whenever that happens. Of two loads the one that
answers last wins, whichever was asked for last, and a promise that rejects writes nothing, so what said "loading"
goes on saying it. A value that is loaded is an async computed, and a change that is saved is an action
([AC-6](reactivity-rules.md#ac-6)).

<!-- fails: THANE423 -->
```typescript
// ❌ BAD — a load by hand: a late answer for an old id replaces a newer one, and a failure leaves `loading` on
const user = signal<User | undefined>(undefined);
const loading = signal(false);

effect(() => {
  loading(true);
  api
    .user(id())
    .then((found) => user(found))
    .finally(() => loading(false));
});
```

<!-- fails: THANE423 -->
```typescript
// ❌ BAD — the same after an `await`
const user = signal<User | undefined>(undefined);
const loading = signal(false);

const load = async () => {
  loading(true);
  user(await api.user(id()));
  loading(false);
};
```

```typescript
// ✅ GOOD — a value that is loaded: the newest run wins, and it has loading() and error()
export const user = computed(async (signal) => api.user(id(), signal));
```

```typescript
// ✅ GOOD — a change the user makes, saved by an action, which may write after an `await`
const saved = signal('');

export const rename = action(async (name: string) => {
  await api.rename(name);
  saved(name);
});
```

A load written by hand in an `action()` keeps the first fault: the calls of an action run side by side, and the one
that answers last writes last. An action is for saving a change the user makes. A value that is loaded is an async
computed, whose `loading()` and `error()` take the place of the signals the load wrote by hand, and the build
refuses the action when the app itself calls it ([THANE436](#thane436)).

```text
src/pages/profile.ts:12:22 - error THANE423: `user(found)` writes a signal in `.then()` outside an `action()`: nothing knows which call started last, or that one failed.
  fix: A load is `const user = computed(async () => api.user(id()))`; a save is `action(async () => …)`, which may write signals after its `await`.
  docs: https://github.com/thanejs/thane/blob/master/docs/lint-rules.md#thane423
```

Where a write is given what the promise gave, as `user(found)` is, the fix quotes that promise as the async computed
to declare, under the signal's name where the write is the signal's own. A promise too long for the sentence is
written `…`, and a `fetch()` is not quoted: in an async computed it takes the run's `signal`
([THANE424](#thane424)). A function that writes nothing of what it waited for gets the general fix.

It reports a signal called with an argument, in every file of the build:

- in a function given to `.then()`, `.catch()` or `.finally()`, and a signal given to one as that function
  (`.then(user)`);
- in an `async` function, after an `await` or a `for await`;
- in a function that is given to one of the app's own which runs it then: `settle(api.user(id()), keep)`, where
  `settle` gives its parameter to `.then()`, or calls it in one or after an `await`.

The signal is one the file declares with `signal()`, a store's, or a signal prop
([Signals, Functions and Their Types](templates.md#signals-functions-and-their-types)).

Not reported:

- a write in the function given to `action()`, or in a function written inside that one;
- a write in the function given to `computed()`, which is [THANE418](#thane418);
- a write before the first `await` of a function (`loading(true)` above);
- what a function written inside an `async` function does when it is called, such as the handler of a connection.
  Values that keep arriving are a signal's, written when the connection says so:

```typescript
// ✅ GOOD — an effect opens the connection, its handler writes each value, and onCleanup() closes it
const price = signal(0);

effect(() => {
  const socket = new WebSocket(`wss://example.com/prices/${symbol()}`);
  socket.onmessage = (message) => price(Number(message.data));
  onCleanup(() => socket.close());
});
```

A function that is called there is followed one call deep, as THANE418 does, in the same file or in another of the
app's: `.then((found) => keep(found))`, `.then(keep)`, or `finish()` or `cart.fill(found)` after an `await`, is
reported there when that function writes a signal as it runs.

```text
`finish()` writes `loading` after an `await` outside an `action()`: nothing knows which call started last, or that one failed.
```

A function of a package, an `async` function and a function that one calls in turn are not followed, and the build
does not see what they write.

A project with loads written by hand can move them over one at a time: `"lint": { "THANE423": "warning" }` in
`thane.config.json` shows each of them and lets the build go on ([Lint Severities](cli.md#lint-severities)).

---

<a id="thane424"></a>

## THANE424 — fetch-without-signal

**Severity:** Warning

When a signal an async computed read changes, the run in flight is overtaken: what it gives is dropped, and the
`signal` its function was given is aborted ([AS-3](reactivity-rules.md#as-3)). A `fetch` that was passed the
signal is cancelled with its run. One that was not goes on to its end, for an answer nothing reads.

<!-- fails: THANE424 -->
```typescript
// ❌ BAD — every keystroke starts a request, and none is cancelled
export const results = computed(async () => {
  const response = await fetch(`/api/search?q=${encodeURIComponent(query())}`);
  return (await response.json()) as string[];
});
```

```typescript
// ✅ GOOD — the request of an overtaken run is cancelled
export const results = computed(async (signal) => {
  const response = await fetch(`/api/search?q=${encodeURIComponent(query())}`, { signal });
  return (await response.json()) as string[];
});
```

```text
src/stores/search.ts:6:26 - warning THANE424: `fetch(`/api/search?q=${encodeURICom…` in the async computed `results` is not given the run's `signal`: an overtaken run's request goes on.
  fix: Take the signal and pass it on: `computed(async (signal) => … fetch(url, { signal }) …)`.
  docs: https://github.com/thanejs/thane/blob/master/docs/lint-rules.md#thane424
```

The load of a page ([Loading a Page's Data](routing.md#loading-a-pages-data)) gets a signal too, aborted when the
visitor goes elsewhere before the page shows: `async ({ params }, signal) => … fetch(url, { signal }) …`.

It is a warning because the value is right either way: the answer of an overtaken run is dropped. It reports a
call of `fetch` (`window.fetch`, `globalThis.fetch` and `self.fetch` too) in the function of an async computed, or
in the load of a page, with no second argument, or with options written in the call that have no `signal`.

It also follows a function that the run calls, one call deep, in the same file or in another of the app's: `getUser(id())`
is reported where the `fetch` in `getUser` has no `signal`. Give the function the signal, `getUser(id(), signal)`, and
pass it on there.

Not reported:

- options that come from somewhere else (`fetch(url, options)`, `fetch(url, { ...options })`), which may hold one;
- a function that keeps what it asked for, in a `Map` or a variable outside it, and gives it again: its request is not
  this run's alone.

---

<a id="thane427"></a>

## THANE427 — plain-read-in-async-computed

**Severity:** Error

A read of an async computed gives the value there is now: `undefined` until it has loaded, and the value before
while it loads again ([AS-1](reactivity-rules.md#as-1)). An async computed that reads another one that way makes
its own request with that value. `await other.load()` waits for the other one's run, gives its value, and fails
when it fails ([AS-6](reactivity-rules.md#as-6)).

<!-- fails: THANE427 -->
```typescript
// ❌ BAD — the first request is for the team `undefined`
export const user = computed(async (signal) => api.user(id(), signal));
export const team = computed(async (signal) => api.team(user()?.teamId, signal));
```

```typescript
// ✅ GOOD — `team` waits for `user`, runs again when `user` does, and fails when `user` fails
export const user = computed(async (signal) => api.user(id(), signal));
export const team = computed(async (signal) => {
  const { teamId } = await user.load();
  return api.team(teamId, signal);
});
```

```text
src/stores/team.ts:6:57 - error THANE427: `user()` in the async computed `team` does not wait for `user`: it is `undefined` until that has loaded.
  fix: Wait for it: `await user.load()`, which gives its value, and fails when `user` fails.
  docs: https://github.com/thanejs/thane/blob/master/docs/lint-rules.md#thane427
```

It reports a call without arguments of an async computed in the function of another, and in a function written
inside that one, in every file of the build. The async computed that is read is one the file declares,
`const user = computed(async …)`, or one known by its type: a store's, or a prop's. Its `loading()` and its
`error()` are read as they are, and are not reported.

---

<a id="thane428"></a>

## THANE428 — no-returned-cleanup

**Severity:** Error

An effect cleans up after a run with `onCleanup()`, called in the run ([SG-5](reactivity-rules.md#sg-5)). What its
function returns is not used. A cleanup that is returned, as React's `useEffect` and Svelte's `$effect` have it, is
never called: the timer keeps running, the listener stays, and each run of the effect adds another. A component's
`onMount` is the same: what it returns is not used, and `onCleanup()` called in it runs when the component is
destroyed.

<!-- fails: THANE428 -->
```typescript
// ❌ BAD — the function that is returned is never called
effect(() => {
  const id = setInterval(tick, delay());
  return () => clearInterval(id);
});
```

```typescript
// ✅ GOOD — registered in the run: it runs before the next run, and when the effect is disposed
effect(() => {
  const id = setInterval(tick, delay());
  onCleanup(() => clearInterval(id));
});
```

```text
src/stores/clock.ts:8:10 - error THANE428: `() => clearInterval(id)` is returned from an effect's function, and nothing calls what an effect returns.
  fix: Register it in the run instead: `onCleanup(() => clearInterval(id))`.
  docs: https://github.com/thanejs/thane/blob/master/docs/lint-rules.md#thane428
```

It reports a function written where the function that `effect()` is given, or an `onMount`, returns: in a `return`, as the body of an
arrow function (`effect(() => () => stop())`), or as a branch of a condition there, in every file of the build.
With the build's type check it also reports what is a function by its type:

- a call, a name or a member that is returned, `effect(() => source.subscribe(update))` or `return stop`. For a
  call that is an arrow function's body the fix says both ways out: `onCleanup(source.subscribe(update))`, or a body
  in braces when the function it gives is no cleanup;
- a function given to `effect()` by name that returns one, `effect(start)`: call it in the effect,
  `effect(() => onCleanup(start()))`.

Not reported: an arrow function's body that is an assignment or a write of a signal
(`effect(() => (handler = pick(mode())))`), which is written for the write, and a value whose type the build
cannot read (`any`).

---

<a id="thane429"></a>

## THANE429 — async-computed-by-name

**Severity:** Warning

An async computed follows the signals its function reads before and after each `await`, because the build compiles
the function where it is written in the call ([AS-2](reactivity-rules.md#as-2)). A function that is given by name
is declared somewhere else and is not compiled. It is followed up to its first `await`, and a signal it reads after
that changes nothing.

```typescript
// ❌ BAD — `shout()` is read after an `await`, in a function the build does not compile
const loadName = async (signal: AbortSignal) => {
  const response = await fetch(`/api/users/${id()}`, { signal });
  const user = (await response.json()) as User;
  return shout() ? user.name.toUpperCase() : user.name;
};
const name = computed(loadName);
```

```typescript
// ✅ GOOD — the function is written in the call
const name = computed(async (signal) => {
  const response = await fetch(`/api/users/${id()}`, { signal });
  const user = (await response.json()) as User;
  return shout() ? user.name.toUpperCase() : user.name;
});
```

```text
src/pages/profile.ts:14:25 - warning THANE429: `loadName` is given to `computed` by name, so the signals it reads after an `await` are not followed.
  fix: Write its body in the call, `computed(async (signal) => …)`, where the build follows it across each `await`.
  docs: https://github.com/thanejs/thane/blob/master/docs/lint-rules.md#thane429
```

It reports a `computed()` whose argument is not a function written in the call, and whose type says the function
gives a promise, in every file of the build. The rest of an async computed holds for it: the newest run wins, and
`signal` is aborted when a run is overtaken. Code that several async computeds share is a function that each calls
from its own body: `computed(async (signal) => format(await loadUser(id(), signal), shout()))`.

---

<a id="thane430"></a>

## THANE430 — optimistic-reads-its-computed

**Severity:** Error

An optimistic value is applied over each value its async computed loads until the save has ended
([AC-3](reactivity-rules.md#ac-3)). One that is worked out from a read of the computed is the value that was on
screen when the action started: when a newer value loads while the save waits (another id, a reload), the old one
plus the change covers it, until the save has ended and the computed has loaded again.

<!-- fails: THANE430 -->
```typescript
// ❌ BAD — the count of before the click, over any count that loads while the save waits
const likes = computed(async (signal) => api.likes(id(), signal));

export const like = action(async () => {
  likes.optimistic((likes() ?? 0) + 1);
  await api.like(id());
});
```

```typescript
// ✅ GOOD — a function of the value it covers, applied over each value that loads
const likes = computed(async (signal) => api.likes(id(), signal));

export const like = action(async () => {
  likes.optimistic((shown) => (shown ?? 0) + 1);
  await api.like(id());
});
```

```text
src/pages/likes.ts:5:3 - error THANE430: `likes.optimistic()` is worked out from `likes()`, and covers any value that loads before the save ends.
  fix: Give it a function of the value it covers: `likes.optimistic((shown) => (shown ?? 0) + 1)`.
  docs: https://github.com/thanejs/thane/blob/master/docs/lint-rules.md#thane430
```

It reports an `optimistic()` of an async computed whose first argument calls that same computed: a value worked out
from it, as above, or a function that reads it in place of the value it is given
(`cart.optimistic((lines) => [...cart(), line])`), whose fix is to read `lines`. The async computed is one the file
declares with `computed(async …)`, or a store's, which is known by its type.

So is a value worked out from it under another name: a `const` of the action
(`const next = [...cart(), line]; cart.optimistic(next)`), and a computed of the file that reads it
(`cart.optimistic(rows().concat(line))`, where `rows` is `computed(() => cart() ?? [])`). The user's choice may be
worked out before, and used in the function: `const done = !todo.done; todos.optimistic((rows) => …done…)`.

Not reported: a value that reads other signals (`likes.optimistic(id() + 1)`), and the computed's `loading()` and
`error()`. A value given with a key ([Actions](api-reference.md#actions)) is held to the same, and the fix keeps
the key.

---

<a id="thane431"></a>

## THANE431 — computed-reads-later-declaration

**Severity:** Error

A `computed()` works out its first value as it is made, and so does a `linked()` signal
([SG-6](reactivity-rules.md#sg-6)). A name it reads that is declared further down does not exist yet: the read throws
`ReferenceError: Cannot access 'total' before initialization`, and the computed keeps that error for every read.

<!-- fails: THANE431 -->
```typescript
// ❌ BAD — `total` does not exist yet when `label` works out its first value
const price = signal(10);
const quantity = signal(2);
const label = computed(() => `Total: ${total()}`);
const total = computed(() => price() * quantity());
```

```typescript
// ✅ GOOD — declared in the order they are worked out
const price = signal(10);
const quantity = signal(2);
const total = computed(() => price() * quantity());
const label = computed(() => `Total: ${total()}`);
```

```text
src/store.ts:3:40 - error THANE431: The computed `label` reads `total` as it is made, and `total` is declared after it, so the read throws.
  fix: Declare `total` above it; if `total` reads it as well, work one of the two out from the signals both read.
  docs: https://github.com/thanejs/thane/blob/master/docs/lint-rules.md#thane431
```

Two computeds that read each other cannot be put in order: whichever comes first reads the other before it exists,
and once both exist, each would be worked out from the other. The fix is to work one of the two out from the
signals both read. A read in a branch that may not run is reported as well, as the order is wrong either way.

It reports a read, in the function of a `computed()` or `linked()`, of a `const` or `let` declared after the call in
the same scope or one around it, where the function runs before that line: in its body, and in the callback of an
array method it calls (`.map()`, `.filter()`, `.find()`, `.reduce()`, `.sort()` and the like).

Not reported: an async computed, which starts on its first read; a read inside a function the computed only makes
(`() => total()`); a function declaration, which exists from the start of its scope; and a computed made inside a
function that is called later, such as a setup or a factory, reading a name of the module declared after that
function.

---

<a id="thane432"></a>

## THANE432 — no-signal-in-computed

**Severity:** Error

A computed's function can run again without a change in what it reads: a read while subscribers run computes again
when any signal was written since ([A Computed Makes No Signals](signals.md#a-computed-makes-no-signals)). What
the function makes is made again. A signal or a linked signal starts over from its first value, and what was
written to the one before is lost; a computed or an effect is one more on each run, and the ones before are not
disposed.

<!-- fails: THANE432 -->
```typescript
// ❌ BAD — a row's signal is made again when `rows` runs again, and a write to it is lost
const items = signal([{ id: 1, done: false }]);
const rows = computed(() => items().map((item) => signal(item)));
```

```typescript
// ✅ GOOD — made once: in the setup or the store, or in the run of an async computed, once for each load
const rows = signal([{ id: 1, done: false }].map((item) => signal(item)));
export const loaded = computed(async (abort) => (await api.items(abort)).map((item) => signal(item)));
```

```text
src/store.ts:2:51 - error THANE432: `signal(item)` makes a signal inside the computed `rows`: each run makes it anew, and what was written to it is lost.
  fix: Make it once, in the setup or the store, or in the function of an async computed, which runs once for each load.
  docs: https://github.com/thanejs/thane/blob/master/docs/lint-rules.md#thane432
```

It reports a call of `signal()`, `computed()`, `linked()` or `effect()` in the function a `computed()` or a
`linked()` is given, there or by its name, and in a function that one gives to a call, which is read as a callback that
runs there (`.map((item) => signal(item))`). A computed made there is reported once, and its own function is held to the
same. It also follows a function that the computed calls, one call deep, in the same file or in another of the app's:
`items().map((item) => toRow(item))` is reported where `toRow` makes a signal, and so is `items().map(toRow)`.

Not reported: the function of an async computed, which runs once for a load; a function the computed makes and
puts in its value (`{ add: () => signal(0) }`), which makes its signal when it is called; a function that keeps what it
makes, in a `Map` or a variable outside it, and gives it again; and a function of the file's own, or one imported from
another module, that has the name of one of the four.

---

<a id="thane433"></a>

## THANE433 — value-as-text

**Severity:** Error

A value in a template is `${…}`. Written as JSX, Vue, Angular or Svelte writes one it is text, and the page shows the
braces. Markup in a string is text too, and the page shows its tags.

<!-- fails: THANE433 -->
```typescript
// ❌ BAD — fix: Write `${name()}`.
export const Hello = defineComponent(() => {
  const name = signal('Ada');
  return html`<p title="{{ name }}">Hello {name()}</p>`;
});
```

<!-- fails: THANE433 -->
```typescript
// ❌ BAD — fix: Make each row a template: `${repeat(items(), (item) => html`<li>${item.name}</li>`)}`.
html`<ul>${items().map((item) => `<li>${item.name}</li>`).join('')}</ul>`;
```

```typescript
// ✅ GOOD
html`
  <p title=${name()}>Hello ${name()}</p>
  <ul>${repeat(items(), (item) => html`<li>${item.name}</li>`, { key: 'id' })}</ul>
`;
```

```text
src/hello.ts:3:32 - error THANE433: `{{ name }}` is text here, and the page shows it with its braces.
  fix: Write `${name()}`.
  docs: https://github.com/thanejs/thane/blob/master/docs/lint-rules.md#thane433
```

It reports, in the markup of an `html` template:

- `{name}`, `{{ name }}` and an escaped `\${name}`, when the file declares a `name` and what is in the braces reads as
  an expression of it. Any other pair of braces is text: `{ "a": 1 }`;
- a block of Svelte's or Angular's: `{#if …}`, `{#each …}`, `@if (…)`, `@for (…)`. A conditional is `when()`, and a
  list `repeat()`;
- a string that starts with a tag, where the content of an element can be it: itself, one of the two of a `? :`, or the
  rows of a `.map(…).join('')`;
- `onclick="save()"`, where `save` is the file's: the browser runs that text as a script of the page, which has no
  `save`. A handler is `@click=${save}`.

Not reported: what stands in a `<code>`, `<pre>`, `<kbd>`, `<samp>`, `<textarea>`, `<script>` or `<style>`, which show
their text as it is written or show none.

---

<a id="thane434"></a>

## THANE434 — no-change-in-place

**Severity:** Error

A signal tells what reads it when it is written with another value. An array that is sorted, an item that is given
another title and a set that is added to are the values they were, so the template, the computeds and the effects that
read them stay as they are. Writing the same array back is no write at all.

```typescript
// ❌ BAD — the page does not change
const todos = signal<Todo[]>([]);

export const byTitle = computed(() => todos().sort((a, b) => a.title.localeCompare(b.title)));
export const add = (todo: Todo) => {
  const next = todos();
  next.push(todo);
  todos(next);
};
export const finish = (id: number) => {
  const found = todos().find((todo) => todo.id === id);
  if (found) found.done = true;
};
```

```typescript
// ✅ GOOD — a new array, and a new object for the item that changed
const todos = signal<Todo[]>([]);

export const byTitle = computed(() => [...todos()].sort((a, b) => a.title.localeCompare(b.title)));
export const add = (todo: Todo) => todos([...todos(), todo]);
export const finish = (id: number) =>
  todos(todos().map((todo) => (todo.id === id ? { ...todo, done: true } : todo)));
```

```text
src/stores/todos.ts:9:3 - error THANE434: `next.push(todo)` changes in place what `todos` holds: it is the same value still, so nothing updates.
  fix: Write a new array: `todos([...todos(), todo])`.
  docs: https://github.com/thanejs/thane/blob/master/docs/lint-rules.md#thane434
```

It reports a method that changes what it is called on (`push`, `pop`, `shift`, `unshift`, `splice`, `sort`, `reverse`,
`fill`, `copyWithin`, and a `Map`'s or a `Set`'s `set`, `add`, `delete` and `clear`), an assignment to a member, `++` and
`--`, and `delete`, on what a signal or a computed holds. It follows that value where the file hands it on:

- read there, `todos().sort()`, or through a `const`;
- an item of it: found with `find()`, `at()` or an index, in a `for … of`, or given to a callback
  (`todos().forEach((todo) => { todo.done = true; })`). A copy of the array, `[...todos()]` or `todos().filter(…)`,
  is a new array of the same items;
- the item of a `repeat()` row and the value of a `when()`, and a parameter of a function of the file that is called
  with one: `@click=${toggle(todo)}` with `const toggle = (row) => { row.done = !row.done; }`.

Not reported:

- a change of a copy: `[...todos()].sort()`, `const next = new Set(picked()); next.add(1); picked(next)`;
- an array that is written as a copy after the change, `next.push(todo); todos([...next])`;
- what is no plain data by its type: an instance of a class, an object with methods, an element of the page, a value
  typed `any`;
- a value handed to a function of another module, which the build does not follow there.

---

<a id="thane435"></a>

## THANE435 — no-endless-effect

**Severity:** Error

An effect follows every signal it reads, the one it writes too. Its own write runs it again, until a run writes no
other value. An effect that adds one to what it reads never comes to that: the page stops with an error as it opens.

<!-- fails: THANE435 -->
```typescript
// ❌ BAD — each run writes another count, and runs the effect again
const query = signal('');
const searches = signal(0);

effect(() => {
  query();
  searches(searches() + 1);
});
```

```typescript
// ✅ GOOD — reads the count without following it, so only `query` runs the effect
const query = signal('');
const searches = signal(0);

effect(() => {
  query();
  searches(untrack(() => searches()) + 1);
});
```

```text
src/stores/search.ts:8:3 - error THANE435: `searches(searches() + 1)` writes `searches` in an effect that reads it, with another value each time: it runs again without end.
  fix: Read it without following it, `untrack(() => searches())`, or write it in the handler that makes the change.
  docs: https://github.com/thanejs/thane/blob/master/docs/lint-rules.md#thane435
```

It reports a write that every run of the effect makes, itself or in a function that it calls (`effect(() => add())`,
`effect(add)`), of a value made from a read of the same signal that can never
be the value it read: that value with something added or taken off (`n() + 1`, `n() - step()`), turned round
(`!open()`), or in a new array or object (`[...rows(), row]`, `{ ...form(), id }`, `rows().filter(isOpen)`), which is
never the one before.

Not reported:

- a write in a condition, or after a `return`: `if (n() > 5) n(n() - 1)` comes to rest;
- a value that may be the one it read, `n(Math.min(n(), 10))` and `text(text().trim())`;
- a write of a signal that another effect, or a computed the effect reads, follows. A development build stops that
  loop as it runs ([Circular Dependencies](signals.md#circular-dependencies)).

---

<a id="thane436"></a>

## THANE436 — load-in-action

**Severity:** Error

A value that the app loads itself is an async computed. Loaded in an action and kept in a signal, it leaves the app
to know what an async computed knows: that it loads, that it failed, and which of two answers is the newest. A change
that is shown before it is saved has nowhere to go but into the loaded value, where the next answer writes over it
([AC-7](reactivity-rules.md#ac-7)).

<!-- fails: THANE436 -->
```typescript
// ❌ BAD — a load kept by hand
const team = signal<Item[]>([]);
export const loadTeam = action(async () => {
  team(await fetchItems());
});

loadTeam();
```

```typescript
// ✅ GOOD — an async computed loads it as it is first read, and `team.reload()` loads it again
export const team = computed(async () => fetchItems());

// A change is shown over what loaded, until it is saved and the list has loaded again
export const removeFromTeam = action(async (id: number) => {
  team.optimistic((shown) => (shown ?? []).filter((item) => item.id !== id), { key: `gone ${id}` });
  await api.remove(id);
});
```

```text
src/stores/team.ts:3:3 - error THANE436: `loadTeam()` loads `team`, and is called as its module loads: a load is an async computed, and an action saves what the user changes.
  fix: Declare `const team = computed(async () => fetchItems())`: `team.reload()` loads again, and `team.optimistic(…, { key })` shows a change.
  docs: https://github.com/thanejs/thane/blob/master/docs/lint-rules.md#thane436
```

| What the action was for                         | What to write                                                              |
| :---------------------------------------------- | :------------------------------------------------------------------------- |
| Loading again: a refresh, a retry, after a save | `team.reload()`                                                            |
| Loading for another id, page or search          | Read that signal in the async computed: it loads again when the signal changes |
| A change shown before it is saved               | `team.optimistic((shown) => …, { key })` in the action that saves it       |
| A copy the user edits, as a form does           | `linked(() => team()?.name ?? '')`                                         |
| A sign-in, whose answer is the user             | `user.reload()` after it, where `user` is an async computed                |

A load and a save look alike in an action: each may write what came back. Who calls the action tells them apart. A
save is started by the user, in the handler of an event. The rule reports an action that

- writes to a signal something it waited for: `team(await fetchItems())`, a variable an `await` filled, one worked out
  from that, or either handed to a function of the same file that writes it; and
- is called by the app itself: from `onMount`, in a setup, or as a module loads, by its name or through a function or
  another action, in any file.

Not reported:

- an action that only a handler calls, whatever it writes: a save that keeps its answer, a search on a button;
- an action that an `effect()` calls. A load that follows a signal is written so, and so is a save of what is typed. For
  the load, read the signal in an async computed;
- an action that writes nothing of what it waited for: `await api.ping(); online(true)`;
- an action that also waits for something and leaves its answer, as a sign-in does as the app starts:
  `await signIn(auth); user(auth.currentUser)`. A load asks for a value and does nothing else;
- a copy of what an async computed loaded: `rows(await team.load())`.

---

<a id="thane437"></a>

## THANE437 — no-dead-link

**Severity:** Error

A link to a path that no route has shows the `notFound` page, or what the server answers, and nothing said so before a
visitor clicked it. `navigate()` and `href()` take the app's own paths by their types; the `href` of a link is text.

```typescript
// ❌ BAD — the app has the routes '/', '/about' and '/users/:id'
html`
  <a href="/abuot">About</a>
  <a href="/usres/${user.id}">Profile</a>
  <a href="/users/:id">Profile</a>
`;
```

```typescript
// ✅ GOOD
html`
  <a href="/about">About</a>
  <a href=${href('/users/:id', { id: user.id })}>Profile</a>
  <a href="/api/export" rel="external">Export</a>
`;
```

```text
src/shell.ts:4:12 - error THANE437: No route of the app has the path `/abuot`.
  fix: Correct the path, or add its route: a link that something else than the app answers has `rel="external"`.
  docs: https://github.com/thanejs/thane/blob/master/docs/lint-rules.md#thane437
```

A link whose value is a name is followed to where its path is written, and the report is there: a variable, an object or
a list of links, each side of a condition, a signal and what it is written, a function, and the props a component is
given, in the same file or in another. A path may have a `${…}` in it, which stands for the text of a parameter and holds
no slash.

```typescript
// ❌ BAD — reported at '/abuot'
const LINKS = [
  { to: '/about', label: 'About' },
  { to: '/abuot', label: 'Us' },
];
html`<nav>${repeat(LINKS, (link) => html`<a href=${link.to}>${link.label}</a>`)}</nav>`;
```

```text
src/links.ts:3:9 - error THANE437: No route of the app has the path `/abuot`, which the link on line 5 goes to.
```

`navigate(path)` is judged in the same way. Its type takes the paths of the app and no `string`, which may be any text:
write `as const` after the object or the list that holds the path, or declare what holds it as
[`RoutePaths`](routing.md#type-safe-routes).

Not reported:

- a path that only the running code knows: one from an API, or worked out by a package;
- a path that a condition may keep from the link: `link.external ? … : html\`<a href=${link.to}>\``;
- another site, `mailto:`, a `#section`, a relative path, and a file: a path with a dot in it, `/report.pdf`;
- a link with `download` or `rel="external"`, which the router leaves to the browser. Write the second for a path that
  a server answers and the app does not: `/api/export`, `/admin`;
- a path with a `%` or a `&` in it, whose characters an address may write in more than one way;
- anything in an app without a route table, and in a file that the app's entry does not reach.

A route that is there and a page that is not are held together already: a route whose `import()` finds no file, or picks
a name its module does not export, stops the build.

---

<a id="thane438"></a>

## THANE438 — component-selector

**Severity:** Error for the build's own class, Warning for the others

A component stands in an element of its own name, `<app-icon>`. A parent's stylesheet addresses it by that name, and the
component's own by `:host`. Other ways of writing it matched nothing, or matched in development and stopped in production.

```typescript
// ❌ BAD
export const Toolbar = defineComponent(() => ({
  template: html`<nav>${AppIcon({ name: 'home' })}</nav>`,
  styles: css`
    .app-icon {
      /* a warning: no element has this class */
      width: 1rem;
    }
    ._app-icon {
      /* an error: the class is the build's own, and another in production */
      width: 1rem;
    }
  `,
}));
```

```typescript
// ✅ GOOD — the element, from a parent
export const Toolbar = defineComponent(() => ({
  template: html`<nav>${AppIcon({ name: 'home' })}</nav>`,
  styles: css`
    app-icon {
      width: 1rem;
    }
  `,
}));

// ✅ GOOD — and :host, from the component itself
export const AppIcon = defineComponent<{ name: string }>(({ props }) => ({
  template: html`<svg><use href="#${props.name}"></use></svg>`,
  styles: css`
    :host {
      display: inline-block;
    }
  `,
}));
```

```text
src/toolbar.ts:5:5 - warning THANE438: `.app-icon` matches nothing: no template here has it, and `AppIcon` is the element `<app-icon>`.
  fix: Write the element's name: `app-icon { … }`.
  docs: https://github.com/thanejs/thane/blob/master/docs/lint-rules.md#thane438
```

| What is written                                   | Severity | What it did                                                                        |
| :------------------------------------------------ | :------- | :--------------------------------------------------------------------------------- |
| `._app-icon` in a stylesheet                      | Error    | Matched in development, and nothing in production, where the class is a short name  |
| `class="_app-icon"` in a template                 | Error    | Gave that element the `:host` rules of `AppIcon`                                    |
| `.app-icon` in the stylesheet of a parent         | Warning  | Nothing                                                                            |
| `header` in the stylesheet of a parent of `Header` | Warning  | Nothing: the element of a component with the name of an element of HTML is `<header->` |
| `app-icon` in the stylesheet of `AppIcon` itself   | Warning  | Nothing: it is one inside this one                                                 |

The second pair is reported only where neither the parent's file nor the component's has an element with that class, or
of that name, and no text in either is that word. The last one is not reported where the component places itself, as a
tree does. The check reads the `css` of the app's files and the `.css` files they import, not a stylesheet that
`index.html` links.

---

## Template Errors

These are reported by the compiler while it compiles a template, as build errors. They are located in the template:
at the text they are about when the compiler knows it (an attribute, an expression), and at the start of the template
otherwise.

| Code     | What it reports                                                                                                                                                                                                                               |
| :------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| THANE006 | An attribute written with a prefix of another framework: `:src=${url()}`, `.value=${name()}`, `?disabled=${busy()}`. Write `src=${url()}` instead. And what React, Vue, Angular and Svelte write in a tag, such as `className`, `key`, `ref`, `v-if`, `(click)` or `@click="save"`. And a value bound to an event handler attribute, `onclick=${…}` or JSX's `onClick=${…}`: write `@click=${…}`. Every other bound attribute that starts with `on` is one too, but on an element with a hyphen in its name |
| THANE007 | A `repeat()` row that is not one element: two root elements or none, a row that is only a directive, a directive or text beside the row's element, or a call of a function that gives a template                                                                                          |
| THANE009 | A template the compiler cannot bind reliably: markup the browser rebuilds (text directly in a table, an `<a>` inside an `<a>`, a `<div>` inside a `<p>`, a `${…}` in the content of a `<textarea>` or a `<title>`, non-option content in a `<select>`), a template that ends inside a tag, a quoted value or a comment, a tag name without a space after it (`<button@click=${go}>`), an attribute written twice on one element, an end tag that ends no element, an element that is not void closed with `/>` (`<div />`), a component written as an element (`<Badge />`, or by its selector, `<todo-item>`), or a `<slot>` |
| THANE010 | A `repeat()` the compiler cannot read. Its row: none, one that is not an arrow function written in the call, a body in braces, more than two parameters, or a parameter that is not a plain name. Its options: a third argument that is not an object literal `{ key, empty }`, an option `repeat()` does not have, a key that is neither a property name nor a function, an `empty` that is not a template, or a fourth argument |
| THANE011 | A `repeat()` empty template that is not one static element: two roots, text outside an element, or a `${…}` in it. It is inserted as one element while the list is empty                                                                      |
| THANE012 | A template reads a name that the compiled bindings of its component declare for themselves (`_subs`, `_b3`: every one starts with `_`), so it would read the compiler's value. Rename the variable                                             |
| THANE013 | Two components of the build with one selector: two components of one name in different files, or two names that derive one selector (`UICard` and `UiCard`). They would share the class their styles are scoped by, and their hot updates. Rename one |
| THANE014 | A `when()` the compiler cannot read: a condition without a template, more than three arguments, a branch that is not a template, a branch that is a template around one `when()` and nothing else, or, for an async computed, options given with a condition, a third argument that is not `{ loading, failed }` written in the call, an option other than those two, or a state that is not a template |
| THANE015 | An event modifier the compiler does not know (`@click.prevnet`), `.passive` with `.prevent`, an event of the DOM written in another case (`@keyDown`), or an `@` without an event (`@=${go}`) |
| THANE016 | A `${…}` alone in a tag that is not an element ref, a `when()` among them, or a ref in a list row |
| THANE017 | A `bind:` other than `bind:value` and `bind:checked`, one of the two on a radio button, `bind:value` on a checkbox, a `class:name` without a condition, or one beside a `class` with a `${…}` |
| THANE018 | `found?.()` in a binding, where `found` is a value the component declares that may be missing (`const found = items().find(…)`), or a prop that may not be passed (`props.label?.()`), and such a signal tested before it is read (`found && found()`): the binding would subscribe to a signal that is not there. Show it inside ``when(found, (s) => html`…`)`` |

<a id="thane006"></a>

### THANE006 — an attribute with a prefix

The prefixes other frameworks bind with mean nothing in a template: Vue's `:src`, and Lit's `.value` for a
property and `?disabled` for an attribute that is there or not. An attribute is bound by its value, and the
compiler writes it the way the attribute needs: `value`, `checked`, `disabled` and the other form and state
attributes as DOM properties ([Attribute Bindings](templates.md#attribute-bindings)).

<!-- fails: THANE006 -->
```typescript
// ❌ BAD
html`<img :src=${url()} />`;
```

<!-- fails: THANE006 -->
```typescript
// ❌ BAD — `.value` is not a binding: the `.` prefix means nothing in a template. fix: Write `value=${…}`.
html`<input .value=${name()} />`;
```

<!-- fails: THANE006 -->
```typescript
// ❌ BAD
html`<button ?disabled=${busy()}>Save</button>`;
```

```typescript
// ✅ GOOD
html`<img src=${url()} /><input value=${name()} /><button disabled=${busy()}>Save</button>`;
```

What React, Vue, Angular and Svelte write in a tag is reported under this code too. A template is HTML, where any name
is an attribute, and one that HTML does not know does nothing: the build would pass, and the element would have no
class, the label no field, the button no handler. The fix is what a template has for it:

| Written                                                                         | In a template                                             |
| :------------------------------------------------------------------------------ | :-------------------------------------------------------- |
| `className`, `htmlFor`, `httpEquiv`, `acceptCharset`; in an `<svg>`, `strokeWidth` | `class`, `for`, `http-equiv`, `accept-charset`; `stroke-width` |
| `defaultValue`, `defaultChecked`                                                 | `value`, `checked`                                        |
| `key=${item.id}` on a row                                                       | `repeat(items(), row, { key: 'id' })`                     |
| `ref=${box}`, `bind:this`, `#box`, `use:action`                                | `<div ${box}>`, with `const box = ref()`                 |
| `on:click`, `v-on:click`, `(click)`, and `@click="save"` with text              | `@click=${save}`                                         |
| `v-bind:src`, `[src]`                                                           | `src=${…}`                                               |
| `v-model`, `[(ngModel)]`                                                        | `bind:value=${signal}`, `bind:checked=${signal}`         |
| `v-if`, `v-show`, `*ngIf`                                                       | `` ${when(open(), html`…`)} `` around the element           |
| `v-for`, `*ngFor`                                                               | `` ${repeat(items(), (item) => html`…`)} `` around it       |
| `textContent`, `innerText`, `v-text`                                            | the value in the content: `<p>${value()}</p>`            |
| `innerHTML`, `dangerouslySetInnerHTML`, `v-html`                                | a template; for markup that comes as text, a `ref()`     |
| `classList`                                                                     | `class:name=${condition}`                                |
| `{...props}`                                                                    | each attribute with its value                             |

Every other attribute of HTML is the same however its letters are cased (`tabIndex`, `readOnly`). An element with a `-`
in its name is another library's, and may have an attribute `key`, `ref` or `classList`.

<!-- fails: THANE006 -->
```typescript
// ❌ BAD — fix: Write `class=…`.
html`<p className=${tone()}>Saved</p>`;
```

<!-- fails: THANE006 -->
```typescript
// ❌ BAD — fix: Write `for=…`.
html`<label htmlFor="email">Email</label>`;
```

```typescript
// ✅ GOOD
html`<p class=${tone()}>Saved</p><label for="email">Email</label>`;
```

A value bound to an event handler attribute is reported under this code too: `onclick=${…}`, `onerror="…${…}"`, and
JSX's `onClick=${…}`, which HTML reads as the same attribute. The browser runs the text of such an attribute as a
script when the event happens, so the value would be code, and text that came from a user or a server would run. A
handler is bound with `@` and the event's name ([Event Handling](event-handling.md)). An `on…` attribute written out
in full, with no `${…}` in it, is the app's own text and stays as it is; the attributes are those the DOM has an event
for, so `once=${…}` on an element of your own is an attribute like any other.

<!-- fails: THANE006 -->
```typescript
// ❌ BAD — fix: Write `@click=${handler}`.
html`<button onclick=${action()}>Save</button>`;
```

```typescript
// ✅ GOOD
html`<button @click=${save}>Save</button>`;
```

<a id="thane007"></a>

### THANE007 — a row is one element

<!-- fails: THANE007 -->
```typescript
// ❌ BAD — two roots
html`<dl>${repeat(terms(), (t) => html`<dt>${t.term}</dt><dd>${t.def}</dd>`)}</dl>`;
```

```typescript
// ✅ GOOD — one element that holds both
html`<dl>${repeat(terms(), (t) => html`<div><dt>${t.term}</dt><dd>${t.def}</dd></div>`)}</dl>`;
```

A row that is only a directive has no element for the list to keep track of, so it is THANE007 too. To leave rows
out, filter the list; to show part of a row, put the `when()` inside the row's element:

<!-- fails: THANE007 -->
```typescript
// ❌ BAD — the row is only a when()
html`<ul>${repeat(items(), (item) => html`${when(item.visible, html`<li>${item.name}</li>`)}`)}</ul>`;
```

```typescript
// ✅ GOOD — filter the list
html`<ul>${repeat(items().filter((item) => item.visible), (item) => html`<li>${item.name}</li>`)}</ul>`;
```

Nothing goes beside the row's element either. The list moves and removes a row by that element, so a directive
beside it would leave nodes in the list that no row owns, and text beside it would never be shown:

<!-- fails: THANE007 -->
```typescript
// ❌ BAD — a when() and a text beside the row's <li>. fix: Write it inside the row's `<li>`.
html`<ul>${repeat(items(), (item) => html`<li>${item.name}</li>${when(item.isNew, html`<b>new</b>`)}`)}</ul>`;
html`<ul>${repeat(items(), (item) => html`<li>${item.name}</li>, `)}</ul>`;
```

```typescript
// ✅ GOOD — inside the row's element
html`<ul>${repeat(items(), (item) => html`<li>${item.name}${when(item.isNew, html`<b>new</b>`)}</li>`)}</ul>`;
```

A comment beside the element is fine, and so is a row that is a child component call, `(item) => Card({ item })`. A
call of any other function is not: what a function gives is no template when the code runs.

<!-- fails: THANE007, THANE403 -->
```typescript
// ❌ BAD — `row` is a function that returns a template
const row = (item: Item) => html`<li>${item.name}</li>`;
html`<ul>${repeat(items(), (item) => row(item))}</ul>`;
```

```typescript
// ✅ GOOD — a component
const Row = defineComponent<{ item: Item }>(({ props }) => html`<li>${props.item.name}</li>`);
html`<ul>${repeat(items(), (item) => Row({ item }))}</ul>`;
```

THANE008, which reported a `when()` on a row's root element, is retired: the code is not reused.

<a id="thane009"></a>

### THANE009 — markup the browser rebuilds

The compiler finds every bound node by its place in the template, as the browser's parser builds it. Markup the
parser moves or rebuilds has no place the compiler can rely on, so it is reported, with the element it is about:
text or an element directly in a `<table>`, `<tbody>` or `<tr>`, a formatting element (`<b>`, `<i>`) left open
where the element around it ends when something follows it (the browser opens it again there), the end tag of a
formatting element before the end tag of an element opened inside it (`<b><i>…</b></i>`), an `<a>` inside an
`<a>`, and anything but `<option>`, `<optgroup>` and `<hr>` in a `<select>`.

An element the parser drops is reported when something is bound to it (an attribute, an event, a ref): a table
part (`<tr>`, `<td>`, `<tbody>`, …) that is not inside a table, `<html>`, `<head>` or `<body>` in a template, and
a `<form>` inside another `<form>`. The browser keeps what is inside such an element and leaves the element out,
so the binding would have nothing to go on. A row of a list in a `<tbody>` is fine: `<tr>` stands at the top of
its own template.

<!-- fails: THANE009 -->
```typescript
// ❌ BAD — the browser moves the <div> out of the table
html`<table><div>${status()}</div></table>`;
// ❌ BAD — <b> is still open where the <p> ends, so the browser opens it again in the next <p>
html`<p><b>${status()}</p><p>Next</p>`;
// ❌ BAD — the browser drops a <tr> that is not in a table, and the click has no element
html`<button>Home</button><tr @click=${open}><td>Orders</td></tr>`;
```

```typescript
// ✅ GOOD
html`<table><tr><td>${status()}</td></tr></table>`;
html`<p><b>${status()}</b></p><p>Next</p>`;
html`<button>Home</button><table><tr @click=${open}><td>Orders</td></tr></table>`;
```

A `${…}` in the content of a `<textarea>`, a `<title>`, a `<style>`, a `<script>` or a `<noscript>` is reported
too. That content is text to the browser: markup written there is characters, so a binding has no node to write to. A
textarea's text is its value, and it is bound in the tag. What a `<noscript>` says is written into the template, or
into `index.html`: an app that runs has its scripts, and never shows it.

<!-- fails: THANE009 -->
```typescript
// ❌ BAD — fix: Bind its value in the tag: `<textarea value=${note()}></textarea>`, or `bind:value=${note}` for a signal it writes.
html`<textarea>${note()}</textarea>`;
```

```typescript
// ✅ GOOD — the value, read; and the value, read and written back
html`<textarea value=${note()}></textarea>`;
html`<textarea bind:value=${note}></textarea>`;
```

A document's title is set in code: a route's `meta: { title }`, `setMeta({ title })` from `thane/router`
([Route Heads](routing.md#route-heads)), or `document.title` in an `effect()`. A component's rules go in its
`styles`, and what changes is bound as a `class:name` or a `style` attribute.

A component directly in an `<svg>` or a `<math>` is reported, and so is HTML in a branch or a row that stands in one.
Both show their own elements alone, and a component's element is one of HTML. A `<foreignObject>` of an `<svg>` holds
HTML, and an `<mtext>` of a `<math>` does.

<!-- fails: THANE009 -->
```typescript
const Dot = defineComponent(() => html`<circle r="2" />`);
// ❌ BAD — nothing would show
export const Chart = defineComponent(() => html`<svg>${Dot()}</svg>`);
```

```typescript
// ✅ GOOD — a shape is a fragment
const dot = html`<circle r="2" />`;
export const Chart = defineComponent(() => html`<svg>${dot}</svg>`);
```

A template that ends inside a tag, a quoted value or a comment is reported too. The browser drops a tag that is
not finished, and reads a value without its closing quote, or a comment without its `-->`, to the end of the
template, so nothing after it is shown and no `${…}` in it is bound.

<!-- fails: THANE009 -->
```typescript
// ❌ BAD — the value of class has no closing quote, so the rest of the template is the value
html`<p class="note>${status()}</p>`;
```

<!-- fails: THANE009 -->
```typescript
// ❌ BAD — the comment has no end, so the paragraph is inside it
html`<!-- the status <p>${status()}</p>`;
```

```typescript
// ✅ GOOD
html`<p class="note">${status()}</p>`;
html`<!-- the status --><p>${status()}</p>`;
```

An end tag that ends no element is reported, and so is an element closed with `/>` that is not a void element.
A browser drops an end tag with nothing open to end, and it reads `/>` as `>`: `<div />` opens a `<div>` that
what follows is put inside, to the end of its parent. Void elements (`<input />`, `<br />`, `<img />`) and the
elements of an `<svg>` (`<path />`) end with `/>` as before. The fragment JSX writes, `<>…</>`, is reported the
same way: a template takes several elements side by side, with nothing around them.

<!-- fails: THANE009 -->
```typescript
// ❌ BAD — fix: Write `<div></div>`.
html`<section><div class="spacer" /><p>${status()}</p></section>`;
```

<!-- fails: THANE009 -->
```typescript
// ❌ BAD — the </span> ends nothing: the </div> before it ended the <span> too
html`<div><span>${status()}</div></span>`;
```

```typescript
// ✅ GOOD
html`<section><div class="spacer"></div><p>${status()}</p></section>`;
html`<div><span>${status()}</span></div>`;
```

A component written as an element is reported too. `<Badge count=${n()} />` is an unknown element, `<badge>`, to
the browser, and no component is mounted: a component is placed with a call in the content
([Child Components](templates.md#child-components-in-templates)). An element's name is written in lower case; a
name of HTML in capitals (`<DIV>`) is the same element, and is left alone.

<!-- fails: THANE009 -->
```typescript
// ❌ BAD — fix: Place the component with a call in the content: `${Badge({ … })}`, with its props in the object.
html`<p><Badge count=${count()} /></p>`;
```

```typescript
// ✅ GOOD
html`<p>${Badge({ count: count() })}</p>`;
```

An attribute written twice on one element is reported too. A browser keeps the first of the two and drops the
other, and a binding in the one it drops would do nothing. `bind:value` is the `value` binding and
`bind:checked` the `checked` one, so neither stands beside a `value=…` or a `checked`.

<!-- fails: THANE009 -->
```typescript
// ❌ BAD — fix: Write one `@click`, with a handler that does both.
html`<button @click=${save} @click=${close}>Save</button>`;
```

<!-- fails: THANE009 -->
```typescript
// ❌ BAD — fix: Write it once: `bind:value=${signal}` is the `value` binding too.
html`<input value=${name()} bind:value=${name} />`;
```

```typescript
// ✅ GOOD — one handler; and a binding, with the field's own handler for the same event beside it
html`<button @click=${saveAndClose}>Save</button>`;
html`<input bind:value=${name} @input=${check} />`;
```

<a id="thane010"></a>

### THANE010 — repeat()'s row and options are written in the call

The compiler reads a list where it is written: the row's template in the row function, and the options in the
object after it. The row is an arrow function that returns its template directly, and its parameters are two
plain names, the item and its index.

<!-- fails: THANE010 -->
```typescript
// ❌ BAD — a row function by its name, and a row with a body in braces
html`<ul>${repeat(items(), renderRow)}</ul>`;
html`<ul>${repeat(items(), (item) => { return html`<li>${item.name}</li>`; })}</ul>`;
```

<!-- fails: THANE010 -->
```typescript
// ❌ BAD — an item taken apart, and a parameter with a type
html`<ul>${repeat(items(), ({ id, name }) => html`<li data-id=${id}>${name}</li>`)}</ul>`;
html`<ul>${repeat(items(), (item: Item) => html`<li>${item.name}</li>`)}</ul>`;
```

```typescript
// ✅ GOOD — an arrow function of the item, and of its index, that returns the row's template
html`<ul>${repeat(items(), (item) => html`<li data-id=${item.id}>${item.name}</li>`)}</ul>`;
html`<ul>${repeat(items(), (item, index) => html`<li>${index + 1}. ${item.name}</li>`)}</ul>`;
```

The item has the type of the list's items, so its parameter needs none. A row that reads nothing of its item
takes no parameter: ``() => html`<li>…</li>` ``.

<!-- fails: THANE010 -->
```typescript
// ❌ BAD — a key function as the third argument, and options in a variable
html`<ul>${repeat(items(), (item) => html`<li>${item.name}</li>`, (item) => item.id)}</ul>`;
html`<ul>${repeat(items(), (item) => html`<li>${item.name}</li>`, options)}</ul>`;
```

```typescript
// ✅ GOOD — the options, written in the call
html`<ul>${repeat(items(), (item) => html`<li>${item.name}</li>`, { key: 'id' })}</ul>`;
html`<ul>${repeat(items(), (item) => html`<li>${item.name}</li>`, { key: (item) => item.id, empty: html`<li>None</li>` })}</ul>`;
```

<a id="thane011"></a>

### THANE011 — the empty template is one static element

<!-- fails: THANE011 -->
```typescript
// ❌ BAD — text alone, two roots, a binding
html`<ul>${repeat(items(), (item) => html`<li>${item.name}</li>`, { empty: html`No items` })}</ul>`;
html`<ul>${repeat(items(), (item) => html`<li>${item.name}</li>`, { empty: html`<li>No</li><li>items</li>` })}</ul>`;
html`<ul>${repeat(items(), (item) => html`<li>${item.name}</li>`, { empty: html`<li>No ${noun()}</li>` })}</ul>`;
```

```typescript
// ✅ GOOD
html`<ul>${repeat(items(), (item) => html`<li>${item.name}</li>`, { empty: html`<li class="empty">No items</li>` })}</ul>`;
```

<a id="thane012"></a>

### THANE012 — names the compiled bindings keep for themselves

The binding code the compiler writes into each component declares variables of its own, and every one of their names starts with `_` (`_subs`, a bound element's `_b3`, a row's `_el`, a listener's event `_e`). Any other name is yours: a template may read a setup variable named `e`, `item` or `b3`. A template that reads a setup variable, import or global whose name is one of the compiler's would read the compiler's variable, so the build stops instead:

<!-- fails: THANE012 -->
```typescript
// ❌ BAD — `_subs` is a name of the compiled bindings
export const Feed = defineComponent(() => {
  const _subs = signal(0);
  return html`<p>${_subs()}</p>`;
});
```

```typescript
// ✅ GOOD
export const Feed = defineComponent(() => {
  const subscribers = signal(0);
  return html`<p>${subscribers()}</p>`;
});
```

<a id="thane013"></a>

### THANE013 — one selector, one component

A component's selector names its host element, the class its styles are scoped by and its hot updates. Two components
of a build with one selector would share all three, so the build stops: two components of one name in different
files, or two names that derive one selector (`UICard` and `UiCard` are both `ui-card`).

```typescript
// ❌ BAD — src/pages/home.ts and src/pages/admin.ts each declare a Row: both get the selector `row`
const Row = defineComponent<{ label: string }>(({ props }) => html`<li>${props.label}</li>`);
```

```typescript
// ✅ GOOD — another name for one of them
const AdminRow = defineComponent<{ label: string }>(({ props }) => html`<li>${props.label}</li>`);
```

<a id="thane014"></a>

### THANE014 — a conditional has a template

<!-- fails: THANE014 -->
```typescript
// ❌ BAD — a condition without a template, and a branch that is not a template
html`<div>${when(open())}</div>`;
html`<div>${when(open(), props.label)}</div>`;
// ❌ BAD — a function that takes nothing. fix: Write the template itself, `html`…``: a function is for a branch that reads the value, `(value) => html`…``.
html`<div>${when(open(), () => html`<p>Open</p>`)}</div>`;
// ❌ BAD — a template around one when(), as a branch. fix: Write the `when()` itself there, without the template around it: `when(a(), A, when(b(), B, C))`.
html`<div>${when(open(), html`<p>Open</p>`, html`${when(busy(), html`<p>Busy</p>`)}`)}</div>`;
// ❌ BAD — a function that takes nothing and gives one when(). fix: Write the `when()` itself as the branch, with no function and no template around it: `when(a(), when(b(), B, C))`.
html`<div>${when(open(), () => html`${when(busy(), html`<p>Busy</p>`)}`)}</div>`;
```

```typescript
// ✅ GOOD
html`<div>${when(open(), html`<p>Open</p>`)}</div>`;
html`<div>${when(open(), html`<p>${props.label}</p>`)}</div>`;
// ✅ GOOD — a branch that is another when(): open, or else busy, or else closed
html`<div>${when(open(), html`<p>Open</p>`, when(busy(), html`<p>Busy</p>`, html`<p>Closed</p>`))}</div>`;
html`<div>${when(open(), when(busy(), html`<p>Busy</p>`))}</div>`;
```

For an async computed, `when()` is given the computed itself, what shows once it has loaded, and its options,
written in the call ([An Async Computed](directives/when.md#an-async-computed)):

<!-- fails: THANE014 -->
```typescript
const user = computed(async (signal) => api.user(id(), signal));

// ❌ BAD — an option `when()` does not have. fix: Write `{ loading: html`…`, failed: html`…` }`: either can be left out, and shows nothing then.
html`${when(user, (u) => html`<h1>${u.name}</h1>`, { pending: html`<p>Loading…</p>` })}`;
// ❌ BAD — an else-branch, where an async computed has options
html`${when(user, (u) => html`<h1>${u.name}</h1>`, html`<p>Loading…</p>`)}`;
// ❌ BAD — a state that is not a template
html`${when(user, (u) => html`<h1>${u.name}</h1>`, { failed: () => html`<p>Failed</p>` })}`;
```

```typescript
const user = computed(async (signal) => api.user(id(), signal));

// ✅ GOOD
html`${when(user, (u) => html`<h1>${u.name}</h1>`, { loading: html`<p>Loading…</p>`, failed: html`<p>Failed</p>` })}`;
```

Options given with a condition are the same error, which the type of the condition tells:
`when(user(), …, { loading })` is a conditional on the value, and `when(user, …, { loading })` shows the computed.

```text
src/pages/profile.ts:11:63 - error THANE014: `when()` is given the options `{ loading: html`<p>Loading…</p>` }` with `user()`, which is not an async computed.
  fix: Give it the async computed itself, `when(user, …)`, or a template as the else-branch: `when(c, html`…`, html`…`)`.
  docs: https://github.com/thanejs/thane/blob/master/docs/lint-rules.md#thane014
```

<a id="thane015"></a>

### THANE015 — an event modifier the compiler knows

<!-- fails: THANE015 -->
```typescript
// ❌ BAD — `prevnet` is not an event modifier. fix: Write `@submit.prevent`.
html`<form @submit.prevnet=${save}>…</form>`;
// ❌ BAD — a passive listener cannot prevent the default
html`<div @wheel.passive.prevent=${zoom}>…</div>`;
```

```typescript
// ✅ GOOD
html`<form @submit.prevent=${save}>…</form>`;
```

The modifiers are listed in [Event Handling](event-handling.md#modifiers). An unknown one would otherwise be dropped
without a word, and the handler run without the `preventDefault()` it asked for.

The name of an event is written as the DOM has it, in lower case. A listener of `keyDown` is one of an event that
never comes. An event of your own is called what you call it:

<!-- fails: THANE015 -->
```typescript
// ❌ BAD — fix: Write `@keydown`.
html`<input @keyDown=${move} />`;
```

<a id="thane016"></a>

### THANE016 — a value alone in a tag is an element ref

<!-- fails: THANE016 -->
```typescript
// ❌ BAD — kept in the template as text; an attribute takes name=${…}
html`<input ${disabled()} />`;
// ❌ BAD — a conditional goes in content. fix: Write `${when(open(), html`<p class="note">Open</p>`)}`.
html`<p class="note" ${when(open())}>Open</p>`;
// ❌ BAD — a ref in a list row would name one row's element
html`<ul>${repeat(items(), (item) => html`<li ${selected}>${item.name}</li>`)}</ul>`;
```

```typescript
// ✅ GOOD — an attribute and a ref the component declares, in a conditional that is written around its element
export const Search = defineComponent(() => {
  const input = ref<HTMLInputElement>();
  return html`${when(open(), html`<input disabled=${disabled()} ${input} />`)}`;
});
```

A `${…}` alone in a tag would otherwise be left in the markup as text. For a `when()` there, the message is the
line to write: the element as it is, inside the `when()`. In a row, read the element the event happened on in a
handler (`e.target`), or give the row a component of its own that holds the ref. A row's `e.currentTarget` is the
list's element, which holds the one listener of every row.

<a id="thane017"></a>

### THANE017 — `bind:` and `class:`

<!-- fails: THANE017 -->
```typescript
// ❌ BAD — there is no bind:text; class:name needs its condition
html`<p bind:text=${label} class:active>…</p>`;
```

```typescript
// ✅ GOOD
html`<input bind:value=${label} /><p class:active=${selected()}>…</p>`;
```

Any other `bind:` is reported, with what a template has for it: `bind:this` is a [ref](templates.md#element-refs), and
`bind:group` a radio group's one signal. So is `bind:checked` or `bind:value` on a radio button, and `bind:value` on a
checkbox. A browser tells a page which radio of a group is chosen, and not which one no longer is, so with a signal for
each the ones chosen before would stay `true` ([Two-Way Bindings](templates.md#two-way-bindings)):

<!-- fails: THANE017 -->
```typescript
// ❌ BAD — fix: Write `checked=${size() === 's'} @change=${size('s')}` on each radio, with one signal for the group.
html`<input type="radio" name="size" bind:checked=${small} />`;
```

A `class` with a `${…}` is written whole each time a signal in it changes, and takes away what a `class:name` beside it
had added. An element has one or the other ([Class Toggles](templates.md#class-toggles)):

<!-- fails: THANE017 -->
```typescript
// ❌ BAD — fix: Write one: `class="box ${tone()} ${open() ? 'open' : ''}"`.
html`<p class="box ${tone()}" class:open=${open()}>…</p>`;
```

```typescript
// ✅ GOOD — toggles beside a class that is written out, or one `class`
html`<p class="box" class:open=${open()} class:wide=${wide()}>…</p>`;
html`<p class="box ${tone()} ${open() ? 'open' : ''}">…</p>`;
```

<a id="thane018"></a>

### THANE018 — a signal that may be missing

<!-- fails: THANE018 -->
```typescript
const found = products().find((p) => p().id === id); // Signal<Product> | undefined

// ❌ BAD — every binding subscribes as the component mounts, to a signal that may not be there
html`<h1>${found?.().title}</h1>`;
```

```typescript
const found = products().find((p) => p().id === id); // Signal<Product> | undefined

// ✅ GOOD — the branch reads the signal, and subscribes, only while there is one
html`${when(found, (product) => html`<h1>${product().title}</h1>`, html`<p>Not found</p>`)}`;
```

A prop that may not be passed is the same case: `props.label?.()` in a binding is the error, and
``when(props.label, (label) => html`…${label()}…`)`` is what to write. So is a prop taken out of the props
(`const { label } = props`, then `label?.()`), and a binding that tests the signal before it reads it:
`${props.label && props.label()}` and `${found ? found().title : ''}` subscribe to the signal as the component
mounts, whatever the test finds.

```typescript
// ✅ GOOD — a child whose `label` prop is optional
export const Badge = defineComponent<{ label?: ReadonlySignal<string> }>(({ props }) => {
  return html`<span class="badge">${when(props.label, (label) => html`${label()}`, html`New`)}</span>`;
});
```

A signal the component declares (`const count = signal(0)`) or imports is always there: `count?.()` binds as `count()`.
An event binding subscribes to nothing and is not reported: `@click=${props.onClose?.()}`, where
`onClose?: () => void`, calls the callback on the click when the parent passed one.

---

## Async Computed and Action Errors

Reported by the compiler while it compiles an async computed
([Async Computeds](api-reference.md#async-computeds)) or the function of an action
([Actions](api-reference.md#actions)), as a build error at the code it is about. Like a template error it cannot be
turned off: what it reports would not be compiled correctly.

<a id="thane425"></a>

### THANE425 — an optimistic value is written in its action

`user.optimistic(next)` shows a value until the action that made it has saved it: the value is removed when that
call of the action throws, and gives way to what `user` reloads when it returns
([AC-2](reactivity-rules.md#ac-2)). The build ties each `optimistic()` to its call where it is written: in the
function given to `action()`, or in a function written inside that one. An `optimistic()` anywhere else has no
call to belong to, and nothing would take its value away again.

<!-- fails: THANE425 -->
```typescript
// ❌ BAD — a handler is no action: nothing says when the name has been saved, or that it was not
const user = computed(async (signal) => api.user(signal));

const rename = (name: string) => {
  user.optimistic((current) => ({ ...current, name }));
  void api.rename(name);
};
```

<!-- fails: THANE425 -->
```typescript
// ❌ BAD — a function the action calls: it is not written in the action
const user = computed(async (signal) => api.user(signal));

const show = (name: string) => user.optimistic((current) => ({ ...current, name }));
export const rename = action(async (name: string) => {
  show(name);
  await api.rename(name);
});
```

```typescript
// ✅ GOOD — in the function given to action()
const user = computed(async (signal) => api.user(signal));

export const rename = action(async (name: string) => {
  user.optimistic((current) => ({ ...current, name }));
  await api.rename(name);
});
```

```text
src/pages/profile.ts:8:8 - error THANE425: `user.optimistic()` is not written in the function of an action, and an optimistic value belongs to the action that saves it.
  fix: Call it in the function given to `action()`: `const save = action(async () => { user.optimistic(…); await … });`.
  docs: https://github.com/thanejs/thane/blob/master/docs/lint-rules.md#thane425
```

The function of an action is the one written in the call. An action that is given its function by name,
`action(save)`, is an action too, and an `optimistic()` in `save` is this error: write the function in the call.

The build reports the `optimistic()` of what it knows to be an async computed, by its type or by its declaration in
the file, `const user = computed(async …)`. A method of that name on another object is left as it is.

<a id="thane426"></a>

### THANE426 — an async computed has one value for a run

A run of an async computed ends with one value: what its function returns
([AS-3](reactivity-rules.md#as-3)). A source that gives a value time after time has no such end, so the build
refuses a `for await` in the function, and a generator in its place.

<!-- fails: THANE426 -->
```typescript
// ❌ BAD — each tick is a value, and the run never ends
const price = computed(async (signal) => {
  let last = 0;
  for await (const tick of ticks(symbol(), signal)) last = tick;
  return last;
});
```

<!-- fails: THANE426 -->
```typescript
// ❌ BAD — a generator
const price = computed(async function* () {
  for await (const tick of ticks(symbol())) yield tick;
});
```

```typescript
// ✅ GOOD — the values are a signal's: an effect opens the source and writes each one, and onCleanup() closes it
const price = signal(0);

effect(() => {
  const socket = new WebSocket(`wss://example.com/prices/${symbol()}`);
  socket.onmessage = (message) => price(Number(message.data));
  onCleanup(() => socket.close());
});
```

```text
src/pages/ticker.ts:9:3 - error THANE426: `for await` in the async computed `price` gives a value on each turn, and an async computed has one value for a run.
  fix: Keep the values in a `signal()`: an `effect()` opens the source and writes each one, and `onCleanup()` closes it.
  docs: https://github.com/thanejs/thane/blob/master/docs/lint-rules.md#thane426
```

When `symbol()` changes, the effect's cleanup closes the old connection before the next one opens, and a message
that arrives late for the old symbol reaches nobody.

It also reports `await using` in the function: such a declaration waits where its block ends, at a place the
function does not write, so the build cannot follow the run across it. Declare the resource with `const`, and
release it in a `finally` with an `await` of its own:

<!-- fails: THANE426 -->
```typescript
// ❌ BAD — the wait is where the block ends
const rows = computed(async () => {
  await using connection = await open(source());
  return connection.rows();
});
```

```typescript
// ✅ GOOD — the wait is written
const rows = computed(async () => {
  const connection = await open(source());
  try {
    return await connection.rows();
  } finally {
    await connection.close();
  }
});
```

An `await` in a function written inside the async computed's function is that function's own, and so are its
`for await` and its `await using`: the build reports none of them.

---

## Build Errors

<a id="thane200"></a>

### THANE200 — no tsconfig.json for the type check

Every build and every [`thane check`](cli.md#thane-check) runs the type check, which reads the project's own
`tsconfig.json`. A project without one, or with one that cannot be read as JSON, stops the build: the check cannot
run, and without the types the compiler cannot tell which values are signals. `--no-strict-type-check` does not
change this. `thane init` writes a `tsconfig.json` that extends `thane/tsconfig.json`.

<a id="thane202"></a>

### THANE202 — a fault of the compiler's own

The compiler stopped on something it should have handled. Whatever the source that led to it, this is a bug in Thane:
report it, with the template it stopped on, at https://github.com/thanejs/thane/issues.

<a id="thane203"></a>

### THANE203 — a source the type check did not read

The build compiles a file of the project that the type check did not read: the project's `tsconfig.json` does not
include it. It is most often the entry, in a folder that `include` leaves out. A file that an included file imports
is read wherever it is.

```text
app/main.ts - error THANE203: The build compiles this file, and the type check did not read it: `tsconfig.json` does not include it.
  fix: Add the file's folder to `include` in `tsconfig.json`: the compiler follows signals by their types.
  docs: https://github.com/thanejs/thane/blob/master/docs/lint-rules.md#thane203
```

Without its types the compiler would tell the file's signals from its functions by how they are written, and a
signal that an object or a list's item holds would not be followed. Add the folder to `include`, beside the two
entries `thane/tsconfig.json` has:

```jsonc
{
  "extends": "thane/tsconfig.json",
  "include": ["src/**/*.ts", "app/**/*.ts", ".thane/types/**/*.d.ts"],
}
```

It stops the build with `--no-strict-type-check` too, and [`thane check`](cli.md#thane-check) reports it.

← [Back to Docs](README.md)
