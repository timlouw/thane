# Styling

Thane uses **Light DOM** — components render as regular DOM elements, not inside Shadow DOM. Styles are scoped automatically: each selector is prefixed with the component's class, and the stylesheet is added to the page through `adoptedStyleSheets`.

## Scoped Styles

Return a `styles` property from your component using the `css` tagged template:

```typescript
export const UiCard = defineComponent(() => ({
  template: html`<div class="card"><h1>Hello</h1></div>`,
  styles: css`
    .card {
      padding: 1rem;
      border: 1px solid #ddd;

      & h1 {
        color: blue;
      }
    }
  `,
}));
```

The styles are automatically scoped to the class of the component's host element, `<ui-card class="_ui-card">`. The CSS becomes:

```css
._ui-card .card {
  padding: 1rem;
  border: 1px solid #ddd;

  & h1 {
    color: blue;
  }
}
```

A stylesheet is added to the page once per component type (`adoptedStyleSheets`), with its first instance, regardless of how many instances exist.
A production build writes the scoped text into the app. It needs the whole text for that: with a `${…}` in the `css` template, the app scopes the stylesheet as it runs, and bundles the code that does (about 0.6 KB in gzip). For a value that changes, use a CSS variable.
The selectors of an app's components differ (two alike fail the build, THANE013), so one component's styles never
apply to another's host.

## `:host` Selector

Use `:host` to style the component's root element itself:

```typescript
styles: css`
  :host {
    display: block;
    max-width: 800px;
    margin: 0 auto;
  }
`;
```

`:host` is rewritten to the class of the component's host element (`._ui-card`), so it is that element and no other: a class your template writes, `class="ui-card"` included, is another one.

### A Component From Outside

A parent or a global stylesheet addresses a component by its element:

```typescript
export const Dashboard = defineComponent(() => ({
  template: html`<main>${UiCard()}</main>`,
  styles: css`
    ui-card {
      margin: 1rem;
    }
  `,
}));
```

The rule becomes `._dashboard ui-card`, so it is about the cards in this component and no others. What addresses a
component's element, and what does not:

| Where the rule is              | What to write      | What it means                                                       |
| :----------------------------- | :----------------- | :------------------------------------------------------------------ |
| The component's own stylesheet | `:host { … }`      | Its element                                                         |
| The component's own stylesheet | `.ui-card { … }`   | An element in its template with that class, if there is one         |
| The component's own stylesheet | `ui-card { … }`    | A card inside this card, and never this one: a warning              |
| A parent's stylesheet          | `ui-card { … }`    | Its element                                                         |
| A parent's stylesheet          | `.ui-card { … }`   | An element with that class. A warning where no template has one     |
| Anywhere                       | `._ui-card { … }`  | The class is the build's own, and another in production: an error   |

The warnings and the error are [THANE438](lint-rules.md#thane438). The error is one in a template too: `class="_ui-card"`
would give an element of the app the card's `:host` rules. A component that has the name of an element of HTML gets a
hyphen after it, so that the two stay apart: `Header` is `<header->`, and its parent writes `header- { … }`.

A [page](routing.md#pages) has no element of its own name. `:host` in its stylesheet is the `<router-outlet>` it stands in.

### `:host()` with Conditions

```typescript
styles: css`
  :host(.active) {
    border-color: blue;
  }
`;
```

Becomes `._ui-card.active { border-color: blue; }`. The condition can be any compound selector, including pseudo-classes with their own parentheses: `:host(:not(.disabled).active)` becomes `._ui-card:not(.disabled).active`.

### `:host-context()`

`:host-context(X)` styles the component when it sits inside an element that matches `X`, typically a theme class on a page wrapper:

```typescript
styles: css`
  :host-context(.dark) .title {
    color: white;
  }
`;
```

The compiler rewrites it to `.dark & .title`, which is scoped to `.dark ._ui-card .title`. It matches when an **ancestor** matches `X`; to style the component element itself by its own class, use `:host(X)`. The argument is one compound selector, as in Shadow DOM CSS.

## CSS Nesting

A stylesheet may nest its rules, with native CSS Nesting (the `&` selector). Scoping does not need it: a rule inside a rule is left as written, for the browser. The browsers Thane builds for have it:

| Chrome | Firefox | Safari | Edge |
| :----: | :-----: | :----: | :--: |
|  120+  |  117+   | 17.2+  | 120+ |

Use `&` for nested selectors:

```typescript
styles: css`
  .nav {
    display: flex;

    & .link {
      color: inherit;

      &:hover {
        color: blue;
      }
    }
  }
`;
```

## At-Rules and Comments

- `@media`, `@supports`, `@container` and `@layer` blocks are scoped inside, like top-level rules.
- `@layer a, b;` declares the layers' order as usual (the compiler writes it as one empty `@layer` block per name).
- `@charset` is removed: it means nothing in a stylesheet string.
- `@import` is removed, and the build prints a warning. Thane applies every stylesheet as a constructed stylesheet (`adoptedStyleSheets`), and browsers ignore `@import` there. Load such a stylesheet with a `<link>` in `index.html` instead.
- `@keyframes` a component's stylesheet defines are its own: `@keyframes spin` in the `card` component becomes `_card-spin`, and so does every `animation` or `animation-name` in that stylesheet that names it. Two components can each define a `spin`. An animation the stylesheet does not define, such as one from a global stylesheet, keeps its name. Global stylesheets keep their keyframe names.
- `@font-face` is copied as written.
- `@namespace svg url(http://www.w3.org/2000/svg);` works as usual, so `svg|rect` selects the SVG `rect` in the component. The compiler writes an empty `{}` after the statement, which the browser ignores, so the rule after it is scoped like any other.

Comments are removed from stylesheets at build time, in development and production builds.

## CSS File Imports

Import `.css` files as string exports:

```typescript
import styles from './ui-card.component.css';

export const UiCard = defineComponent(() => ({
  template: html`<div class="card">...</div>`,
  styles,
}));
```

The compiler bundles the CSS file and exports its content as a string. Under `thane dev`, a change to the file replaces
the component's styles in the open page, and the component keeps its state ([CLI](cli.md#thane-dev)). TypeScript
knows `.css` imports as soon as the project imports `thane`: its declarations include `client.d.ts`, which declares:

```typescript
declare module '*.css' {
  const css: string;
  export default css;
}
```

## Global Styles

Use `registerGlobalStyles()` for styles that apply globally — resets, typography, theme variables:

```typescript
import { registerGlobalStyles, css } from 'thane';

const resetStyles = css`
  *,
  *::before,
  *::after {
    box-sizing: border-box;
    margin: 0;
    padding: 0;
  }
`;

const themeStyles = css`
  :root {
    --primary: #2563eb;
    --surface: #ffffff;
  }
`;

registerGlobalStyles(resetStyles, themeStyles);
```

Global styles:

- Are **not scoped** — they apply to the entire document.
- Are **deduplicated** — calling `registerGlobalStyles` with the same CSS text twice has no effect.
- Use `adoptedStyleSheets` on the document for efficient application.
- Belong, in `thane dev`, to the module that registers them: when a hot update runs the module again, the sheets it
  registers replace the ones it registered before, in their place ([CLI](cli.md#thane-dev)).

## Toggling Classes

A class that follows a condition is a `class:` toggle in the template, next to the element's static classes, so its
rule lives in the stylesheet like any other:

```typescript
html`<li class="item" class:selected=${selected() === item.id}>${item.label}</li>`;
```

See [Class Toggles](templates.md#class-toggles).

## Light DOM Implications

Because Thane uses Light DOM (no Shadow DOM):

- **Parent styles cascade into children.** A parent's `.card h1` rule applies to `<h1>` inside child components too.
- **Child styles don't leak to siblings or parents** (because they're scoped to the component's class).
- **Global CSS frameworks** (Tailwind, Bootstrap) work without any special integration.
- **CSS variables** work naturally across component boundaries.

## Selector Minification

In production builds (`thane build --prod`), component selectors are minified to shorter names, reducing both CSS and HTML size. `product-card` becomes something like `a-b`: the name of the host element the compiler creates and of a `<product-card>` tag in `index.html`, and the class the component's styles are scoped by.

The renaming is decided from your sources before the build compiles anything, and it is conservative: a selector is renamed only when every appearance of its text in the project is a place the compiler writes itself. Anything else keeps the selector's name everywhere, so a rename can never leave one half of a pair behind:

- a string in your code: a route such as `/product-card/:id`, an asset path, `querySelector('product-card')`;
- a `class` attribute or a hand-written `<product-card>` tag in a template;
- the element in a stylesheet, `product-card { … }`, or the word in a comment or a quoted string there.

A folder whose name starts with a dot, `node_modules`, `dist`, `coverage` and the output folder of the build hold no source of the project, and are not read.

Nothing breaks in those cases; that one selector simply stays long. Emitted JavaScript is never searched or rewritten, so a library that happens to contain the same text is not affected either way.

Only selectors shaped like a custom element name (`my-card`, with a hyphen) are renamed; a single-word selector keeps its name.

## CSS Variables for Theming

Define variables in a parent or global style, and consume them in components:

```typescript
// Global theme
registerGlobalStyles(css`
  :root {
    --accent: #2563eb;
    --radius: 8px;
  }
`);

// Component uses theme variables
styles: css`
  .button {
    background: var(--accent);
    border-radius: var(--radius);
  }
`;
```

← [Back to Docs](README.md)
