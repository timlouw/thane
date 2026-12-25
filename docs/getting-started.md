# Getting Started

## Prerequisites

- [Bun](https://bun.sh) 1.5.0, the version this Thane builds with ([each Thane has its own](cli.md#the-bun-a-thane-builds-with)).
  Where there is only Node and npm, `npm install --save-dev bun@1.5.0` puts it in the project

## A New Project

```bash
bunx thane init my-app
cd my-app
bun install
bun run dev
```

`thane init` writes the files below: an app component that counts clicks, the store that holds the count, and
`AGENTS.md`, the guide to Thane that a coding agent reads before it works on the app.
`thane generate component src/app/user-card` adds a component in `src/app/user-card/`: the path is from the folder
the command runs in ([CLI](cli.md#thane-generate-component)).

## Installation

In a project of your own:

```bash
bun add thane
```

Extend Thane's TypeScript configuration in your `tsconfig.json`:

```json
{ "extends": "thane/tsconfig.json" }
```

It holds the strict options and the folders a project's code is in: `src`, and `.thane/types`, where `thane dev`,
`build`, `serve`, `check` and `types` write hidden type files (the route types that make `navigate()` and a page's route
type-safe). The types of `.css` imports come with `thane` itself.
Your own options go next to `extends`, and override its.

## Project Structure

A project `thane init` creates looks like this:

```
my-app/
  .gitignore
  AGENTS.md
  index.html
  package.json
  tsconfig.json
  src/
    main.ts
    app/
      app.component.ts
      app.component.css
      app.store.ts
```

`src/main.ts` and `index.html` are where the CLI looks by default; `--entry` and `--html` (or the config file) point elsewhere.
A component lives in a folder of its name, its stylesheet next to it, as `thane generate component` writes them. A
store is a module of signals that components import ([State Management](state-management.md)). `bun run check`
reports everything a build would, without building ([`thane check`](cli.md#thane-check)).

### `index.html`

The page that loads the app. The build writes it to `dist/` with a `<script>` for the compiled entry, so you don't add one yourself:

```html
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>my-app</title>
  </head>
  <body></body>
</html>
```

### `src/main.ts`

The application entry point mounts the root component:

```typescript
import { mount } from 'thane';
import { App } from './app/app.component.js';

mount(App);
```

`mount()` renders the component into `document.body` by default. Pass a `target` option for a different element:

```typescript
mount(App, { target: document.getElementById('app')! });
```

### A Component

Define a component with `defineComponent`. The compiler derives its selector, the class of its host element, from
the name it is exported under (`Counter` → `counter`):

```typescript
import { defineComponent, signal, html } from 'thane';

export const Counter = defineComponent(() => {
  const count = signal(0);
  return html`
    <div>
      <h1>Count: ${count()}</h1>
      <button @click=${count(count() + 1)}>+</button>
      <button @click=${count(count() - 1)}>−</button>
      <button @click=${count(0)}>Reset</button>
    </div>
  `;
});
```

A setup that has nothing but its template returns the template; one with styles or lifecycle hooks returns an object,
`{ template, styles, onMount }` ([Components](components.md)). A handler is a function, or a call that runs on the event,
as here.

`html` is imported like the rest: it and the other template markers (`css`, `when`, `repeat`) exist only at build time, where the compiler turns them into DOM code, so they add nothing to the bundle.

## Running the Dev Server

```bash
thane dev
```

This starts a development server at `http://localhost:4200` with:

- A rebuild whenever a source file changes, after which the open pages update in place: a changed component is
  swapped with its state kept, and a change that cannot be swapped reloads them ([CLI](cli.md#thane-dev))
- Source maps enabled
- Browser errors relayed to the terminal — `console.error`, uncaught errors and unhandled rejections
- The lint rules and the type check, reported as you work

## Building for Production

```bash
thane build --prod
```

Output goes to `dist/` by default. Production builds include:

- Template and selector minification
- `console.*` calls stripped
- Tree-shaking of unused exports
- Code splitting for lazy-loaded routes
- Content-hashed filenames

## Serving a Production Build

```bash
thane serve --prod
```

Builds the app and serves the `dist/` directory, rebuilding on changes. A path without a file is answered with
`index.html`, so every route opens.

## Publishing

An app needs no server of its own. `dist/` is files, and the browser loads the data: put the folder on any static host,
and set `index.html` as its answer for a path without a file (many hosts call it a rewrite, or a single-page app).
`thane build --prod --prerender` also writes a page for each route, with its content and its head
([Prerendering](cli.md#prerendering)).

A server is for what files cannot do: an API of your own, a key that must stay secret, or a real 404 status. The
guide that `thane init` puts at the root of a project, `AGENTS.md`, has a whole one of twenty lines.

## Checking

```bash
thane check
```

Reports what a build would, without building: type errors, the [lint rules](lint-rules.md) and template errors, each with what to write instead. An error fails the command. `thane check --json` prints one JSON object for each, for a script or an AI agent to read: see the [CLI Reference](cli.md#thane-check).

`thane dev` and `thane build` run the same type check before they compile, and a type error fails the build: no bundle is written. `--no-strict-type-check` prints type errors as warnings and builds anyway.

## What's Next?

- [Signals](signals.md) — reactive primitives
- [Components](components.md) — component model and lifecycle
- [Templates](templates.md) — template syntax and bindings
- [Async Data](async.md) — values that are loaded and changes that are saved

← [Back to Docs](README.md)
