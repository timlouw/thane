# Event Handling

Bind DOM events using the `@event` syntax inside `html` templates.

## Basic Event Binding

```typescript
const handleClick = () => console.log('Clicked!');

html`<button @click=${handleClick}>Click me</button>`;
```

The compiler transforms `@click=${handler}` into an `addEventListener('click', handler)` call.

A function (an arrow function or a function expression) or a reference (`handler`, `menu.close`) is the
listener: it receives the event. Any other expression, such as a call, runs on the event as written:
`@click=${navigate('/')}` navigates on click, and `@click=${select(item.id)}` selects the item.

Nothing reads the value of such an expression, so one whose value is a function is a type error: in
`@click=${makeHandler(item.id)}` the call would run on every click and the handler it returns would never be
called, and so would `@click=${open() ? close : show}`. Pass the handler itself, or call it in one:
`@click=${(e) => (open() ? close : show)(e)}`.

A signal as the reference is a build error ([THANE414](lint-rules.md#thane414)): `@input=${query}` would call the
signal with the event, and set it to the event. Write a handler that sets it,
`@input=${(e) => query(e.currentTarget.value)}`, or the call the event runs, `@click=${open(true)}`. The error
prints the first for a field's `input` and `change`, and the second for any other event.

## Inline Handlers

Use inline arrow functions directly, or the call itself, which runs on the event:

```typescript
html`<button @click=${() => count(count() + 1)}>+1</button>`;
html`<button @click=${count(count() + 1)}>+1</button>`; // the same
```

## Event Object

Handlers receive the standard DOM event object. The type check that `thane build`, `thane dev` and
`thane check` run gives it the event's type, as lib.dom defines it: in `@click=${(e) => …}`, `e` is a
`PointerEvent`, and in `@keydown=${(e) => …}` a `KeyboardEvent`. A handler written for another event is a
type error there:

```typescript
html`<button @click=${(e: KeyboardEvent) => e.key}>Go</button>`;
// error TS1360: Type '(e: KeyboardEvent) => string' does not satisfy the expected type 'ThaneEventListener<"click", "button">'.
```

Outside a list row the handler is the element's own listener, so `e.currentTarget` is typed as the element: in `<input @input=${(e) => query(e.currentTarget.value)} />` it is an `HTMLInputElement`. A handler in a `repeat()` row is delegated to the list container, so there `e.currentTarget` is the container and stays `EventTarget | null` (`e.target` is the element the event happened on), unless the handler is a listener on the row's element itself (see [In a List Row](#in-a-list-row)). An event that lib.dom does not know, such as a custom event, is typed `any`.

### In the Editor

In an editor an untyped parameter is `any`: it completes nothing, and a wrong use of it is reported by `thane dev`,
`thane check` and the build, not while you type.

An editor that runs TypeScript 6 shows the types of the build with Thane's plugin: hovers, completions and errors inside
handlers. Add TypeScript 6 to the project, `bun add -d typescript@6`, and in VS Code choose "Use Workspace Version" of
TypeScript. Thane builds with a TypeScript of its own all the same. A `tsconfig.json` that extends
`thane/tsconfig.json` names the plugin already; otherwise add it:

```json
{
  "compilerOptions": {
    "plugins": [{ "name": "thane/ts-plugin" }]
  }
}
```

The plugin keeps a second language service over the sources with the template values typed, and answers from it
for a file with templates (its errors) and for a position inside a `${…}` (hovers, completions, signature help);
everything else is the editor's own. The language server of TypeScript 7 loads no plugins.

For a field's value, `bind:value` needs no handler at all
([Two-Way Bindings](templates.md#two-way-bindings)). A handler that is declared outside the template names its
event's type itself, with the element as the `currentTarget`:

```typescript
const handleInput = (event: Event & { currentTarget: HTMLInputElement }) => query(event.currentTarget.value);

html`<input @input=${handleInput} />`;
```

For mouse events:

```typescript
const handleClick = (event: MouseEvent) => {
  console.log(event.clientX, event.clientY);
};

html`<div @click=${handleClick}>Click anywhere</div>`;
```

## Common Events

```typescript
html`
  <input @input=${onInput} @change=${onChange} @focus=${onFocus} @blur=${onBlur} />
  <form @submit=${onSubmit}>
    <button @click=${onClick}>Submit</button>
  </form>
  <div @keydown=${onKeyDown} @keyup=${onKeyUp}></div>
`;
```

## Modifiers

Modifiers after the event name do the common work of a handler, written once in the attribute:

```typescript
html`
  <form @submit.prevent=${save}>…</form>
  <button @click.stop=${addToCart(product.id)}>Add to Cart</button>
  <input @keydown.enter=${search} @keydown.esc=${() => query('')} />
  <div class="backdrop" @click.self=${close}>…</div>
  <button @click.once=${start}>Start</button>
`;
```

| Modifier | What it does |
|:---------|:-------------|
| `.prevent` | calls `event.preventDefault()` before the handler |
| `.stop` | calls `event.stopPropagation()` before the handler |
| `.self` | runs the handler only when the event's target is the element itself, not one of its children |
| `.enter`, `.tab`, `.delete` (Backspace or Delete), `.esc` or `.escape`, `.space`, `.up`, `.down`, `.left`, `.right` | runs the handler only for that key; several keys run it for any of them (`@keydown.enter.esc`) |
| `.once` | runs the handler once: on the first event the other modifiers let through, then the listener is removed |
| `.passive` | registers a passive listener, which the browser does not wait for (scroll and touch events); it cannot prevent the default |
| `.capture` | runs the handler in the capture phase, before the handlers of the element the event happened on |

Modifiers combine in any order: `@keydown.enter.prevent`, `@click.self.once`. The guards (`.self` and the keys) are checked
first, then `.prevent` and `.stop` run, then the handler. An unknown modifier is a build error whose fix names the one
it is close to (THANE015: `@submit.prevnet` has the modifier `prevnet`, which is not an event modifier; fix: write
`@submit.prevent`), and so is `.passive` with `.prevent`.

### In a List Row

A handler in a `repeat()` row runs as it would on its own element. Every handler whose element the event happened in
runs, the innermost first and the row's own element last; a key modifier guards its own handler, so
`@keydown.enter.prevent` leaves every other key alone; and `.stop` keeps the handlers of the elements around it,
and of the list, from running.

The list does this with one listener on its container for all its rows, for the common events that bubble: `click`
and the other mouse, pointer, touch and drag events that bubble, the key events, `input`, `beforeinput`, `change`,
`submit`, `reset`, `focusin`, `focusout`, `wheel`, and copy, cut and paste. A row's handler is delegated to that
listener. It is a listener on its own element instead, one for each row, when:

- it has `.stop`, `.self`, `.once`, `.passive` or `.capture`, each of which depends on the element the listener is
  on;
- its event is any other one. `focus`, `blur`, `mouseenter`, `mouseleave` and `scroll` do not bubble, so they never
  reach the container, and a custom event may not;
- it is on or inside an element whose handler of the same event is a listener of its own, so that the two run in
  the order the event reaches them.

One thing differs between the two: `e.currentTarget` is the list's container in a delegated handler, and the
element in a listener of its own. `e.target` is the element the event happened on in both.

The handler can still call the event's methods itself, for a condition the modifiers cannot express:

```typescript
const onKeyDown = (event: KeyboardEvent) => {
  if (event.key === 's' && event.ctrlKey) {
    event.preventDefault();
    save();
  }
};
```

## Navigate on Click

With the router, a plain `<a href="/about">` to a route already navigates in the app ([Links](routing.md#links)). To navigate from a click on something else, bind `navigate()` directly:

```typescript
import { navigate } from 'thane/router';

html`<button @click=${navigate('/')}>Home</button>`;

// a table row that opens its user
html`<tr @click=${navigate('/users/:id', { id: user.id })}><td>${user.name}</td></tr>`;
```

← [Back to Docs](README.md)
