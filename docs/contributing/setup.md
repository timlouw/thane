# Setup

## Prerequisites

- [Bun](https://bun.sh) 1.5.0, the version in `engines.bun` of `package.json` (the CLI, the unit tests and the
  Playwright E2E tests all run under it: Node.js is not needed)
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

## Moving to Another Bun

Bun parses, bundles, splits and minifies what the compiler emits, so another Bun is another output. Each version of
Thane is therefore made for one version of Bun: `engines.bun` in `package.json` names it exactly, a command that
builds starts on no other ([The Bun a Thane Builds With](../cli.md#the-bun-a-thane-builds-with)), and a new Bun
reaches users with a new version of Thane.

1. Take the measurements to compare with, on the Bun you have: `bun run bench --label before --quick --only 01` and
   `bun run size --json before.json`.
2. Install the new Bun, write its version in `package.json` twice (`engines.bun` and `@types/bun`), and run
   `bun install`. A unit test fails while the three differ.
3. `bun run verify`. `bundler.test.ts` holds what Thane needs of Bun's bundler: the names of files, which errors
   are listed, what a rebuild sees of a package that changed.
4. `bun run bench --label after --quick --only 01`, then `bun run bench:same before after`: when it says the two are
   the same code, there is nothing to measure. Otherwise compare them as [Testing](testing.md) says, and the sizes
   with `bun run size --compare before.json`.
5. A build asks Bun's type checker whether there is a type error, and TypeScript for the errors. The two have to be
   the same TypeScript: `typescript.test.ts` compares `process.versions.typescript` with the version `package.json`
   pins, and [Moving to Another TypeScript](#moving-to-another-typescript) says how to follow.
6. Name the Bun in the changelog and in the prerequisites here and in [Getting Started](../getting-started.md).

## Moving to Another TypeScript

The compiler reads the sources, and checks their types, through the API of TypeScript 7, a native program that
`src/compiler/typescript.ts` starts and asks. `package.json` pins one version, because
`src/compiler/typescript-transport.ts` speaks that version's protocol: Bun gives a child process's streams no
descriptor on Linux and macOS, which TypeScript's own way there needs.

1. Take the output to compare with: `bun run snapshot:output --out before`.
2. Write the new version in `package.json` and run `bun install`, then `bun run verify`. On Linux or macOS
   `typescript.test.ts` asks the compiler through the transport, and fails when Bun has the descriptors: then
   the transport goes.
3. `bun run snapshot:output --out after`, then `bun run snapshot:compare before after`: a new TypeScript changes no
   output.

`typescript-6` among the development dependencies is the last TypeScript that loads editor plugins. Only the tests of
`thane/ts-plugin` run it.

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
