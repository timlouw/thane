# Setup

## Prerequisites

- [Bun](https://bun.sh) >= 1.5.0 (the CLI, the unit tests and the Playwright E2E tests all run under it: Node.js is
  not needed)
- Git

## Clone & Install

```bash
git clone https://github.com/timlouw/thane.git
cd thane
bun install
```

## Build

```bash
bun run build
```

This compiles the compiler and runtime into `dist/`, with the contracts they share, and bundles the editor plugin into `dist/ts-plugin/index.cjs`.

## Example Apps

The Thane store example in `example-apps/store/thane` depends on the framework through a `bun link`, so it always uses your local checkout without copying it. Link the repository once per machine, then install inside the app:

```bash
bun link                              # in the repository root, registers "thane"
cd example-apps/store/thane
bun install                           # creates node_modules/thane -> repository root
bun run start
```

The store app resolves `thane` from `dist/`, so run `bun run build` in the repository root after changing the framework. The React version in `example-apps/store/react` is a standalone Vite app with its own `bun install`. The benchmark in `example-apps/benchmark` installs a packed tarball; `bun run test:benchmark` packs and builds it.

## Dev Server

The CLI runs under **Bun**, not under Node.js. An app starts its dev server with `thane dev`, which is `bun run start` in
the store example. From the repository root the built CLI is a file. Give it an output folder: the default, `./dist`,
is where the CLI itself is built, and a build empties its output folder (`.tmp-*` folders are ignored by git):

```bash
bun dist/compiler/cli/thane.js dev --entry ./e2e/cart-app/main.ts --html ./e2e/cart-app/index.html --out ./.tmp-cart
```

Default port is `4200`. Use `--port` to override.

---

← [Back to Contributing](README.md)
