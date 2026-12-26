# CLI Reference

The Thane CLI is the build tool for compiling, serving and checking Thane applications. It requires the **Bun** runtime.

## Commands

### `thane init`

Create a new project in a folder (the current one when none is given):

```bash
thane init my-app
cd my-app && bun install && bun run dev
```

It writes `package.json` (with the `dev`, `build`, `serve` and `check` scripts, and in `engines.bun` the
[Bun this Thane builds with](#the-bun-a-thane-builds-with)), a `tsconfig.json` that extends
`thane/tsconfig.json`, `.gitignore`, `index.html`, `src/main.ts`, the app component, `src/app/app.component.ts` with its
`app.component.css`, the store that holds its state, `src/app/app.store.ts`, and `AGENTS.md`. It writes over nothing:
when one of those files exists, it stops and writes none.

`AGENTS.md` is the guide to Thane for coding agents, at the root of the project, where an agent that works on the
app reads it before it looks anywhere else: a few examples that between them use every form the compiler accepts,
the exact types of the API, the diagnostics an agent meets with what to write instead, and `thane check` as the way to verify work. It is the guide the package ships, `node_modules/thane/AGENTS.md`, under a first line that names the Thane version it was written from.
The copy stays as it is when the app moves to a later Thane: copy the package's over it then.

### `thane generate component`

Create a component in a folder of its name, under the current directory:

```bash
thane generate component user-card        # user-card/user-card.component.ts and .css
thane generate component ui/user-card     # ui/user-card/user-card.component.ts and .css
```

The name is lowercase words joined by hyphens; the component is exported as `UserCard`, and its stylesheet is imported
as its `styles`. It writes over nothing.

### `thane dev`

Build in watch mode and start a development server.

```bash
thane dev
thane dev --port 3000 --open
thane dev --host 0.0.0.0
```

Default port: `4200`. Always a development build: `thane dev --prod` is an error that names [`thane serve --prod`](#thane-serve), and a `prod` in the config file is for the other commands. Source maps are enabled. All 28 lint rules are active. `console.*` calls are preserved.

`thane dev` and `thane serve` build again when a file the last build read has other content: a source of the
project, a stylesheet it imports, a file it imports from outside the project. A file saved as it was starts no
build. After a build that failed, any source file of the project that changes or appears starts the next one.
Packages are looked at once a second: `bun add`, `bun update` and an edit to a package's file that the app uses each
start a build when they are done, and what a tool keeps in `node_modules` (`node_modules/.cache`) starts none. (Another version of Thane or of TypeScript is what runs the command itself: start
it again after that.)

The server answers a request that names it as `localhost` (or a name under it, `app.localhost`), by an IP address, or
by the name `--host` gives it; on every interface (`--host 0.0.0.0`) it answers to the machine's own name too, and
says at its start that other devices on the network can open it. Any other name is answered with `403`: a page of
another site cannot read the development build by pointing a name of its own at this machine. The socket that
brings updates to a page and its errors to the terminal is open to the pages the server sent and to no other, and
what a page relays is printed as text: without the control characters a terminal would obey, and up to 8,000
characters of a message and thirty lines of a stack. `thane serve` checks the name the same way.

When the port is taken, `thane dev` and `thane serve` ask for another one in a terminal. Started without a terminal, by a script or an agent, they print `Port 4200 is already in use.` and `Start it on a free port: --port <number>.`, and exit with status 1.

The build reruns when a source file changes, and the open pages update in place where they can:

- A changed component file is swapped: each instance of its components is mounted again with the new code and styles,
  in its place, with its props and its state. Each `const` signal at the top level of its setup, or of its file,
  starts from the old one's value, and the children it mounts from the old children's (see
  [Known Limitations](known-limitations.md#hot-updates-keep-signals-by-name)).
- A changed store, helper or stylesheet file, or a component file that exports something else too, runs again with
  every module that imports it, up to the component files, which are swapped. A store keeps the values of its `const`
  signals; the modules that import it read its new code. The global stylesheets a module registers
  (`registerGlobalStyles()`) are its own: the ones it registers as it runs again replace the ones it registered before.
- A module the page has not loaded yet, such as the page of a lazy route nobody has opened, is left out. It takes its
  part of the update when the page loads it, so it reads the same stores as the rest of the page.
- The rest of the page keeps its state: its other components, its stores, the route.

A page that stays open through updates still loads its lazy routes: the server keeps the files of the build a page
loaded from, in `.thane/dev`, for as long as that page is open.

The pages reload when a change reaches the entry (the entry itself, or a module it imports other than through a
component file), when a module that runs again reads a binding of a package that no module of the page imports yet
(the app's first `untrack`) or imports with `import()` a module that nothing in the page imported that way, and for an
asset, `index.html`, or a file the compiler does not read (a JSON file). A page that was away while an update went
out (the computer slept, or `thane dev` was started again) reloads when it comes back. A development bundle holds of
each package only the bindings the app's modules import.

Errors in the browser (`console.error`, uncaught errors and unhandled promise rejections) are printed in the terminal, with their locations in the built files.

### `thane build`

Compile the application into the output directory: a development build, or a production build with `--prod`.

```bash
thane build
thane build --prod --gzip --analyze
thane build --prod --prerender
```

Production mode (`--prod`) enables:

- JavaScript minification (by Bun's bundler), and template and selector minification
- `console.*` call stripping
- `debugger` statement stripping
- Source maps disabled (unless `--sourcemap` is set)

Output file names carry content hashes in every build. With `--no-hash-file-names` an entry file is named for its source alone (`main.js`); a chunk split off it keeps its hash, which is what tells two chunks apart.

A change gives a new name to the files it is in and to those that name them, and the others stay in a visitor's
cache. In an app with lazy pages, what the entry and a page share is a chunk of its own, so a change to one page
renames that page's file and the entry (which names it), and no other page.

Every build runs the project's type check before it compiles, and **a type error fails the build**: the errors are
printed, no bundle is written, and the exit status is 1. `--no-strict-type-check`, or `"strictTypeCheck": false` in
the config file, prints them as warnings and builds anyway. These stop a build with or without it, because
the compiler follows signals by their types:

- a computed called with an argument ([THANE419](lint-rules.md#thane419));
- a project without a `tsconfig.json`, or with one that cannot be read ([THANE200](lint-rules.md#thane200));
- a source of the project that the build compiles and the type check did not read, because `tsconfig.json` does
  not include it ([THANE203](lint-rules.md#thane203));
- a type check that cannot run.

A build that fails prints each diagnostic once, as [`thane check`](#thane-check) prints it, and ends with one line
that counts the errors. It exits with status 1:

```text
src/pages/cart.ts:14:3 - error THANE419: `doubled` is a computed and cannot be written.
  fix: Write the signal it reads (`count`) instead.
  docs: https://github.com/thanejs/thane/blob/master/docs/lint-rules.md#thane419
Build failed with 1 error.
```

`thane dev` and `thane serve` print the same after each build that fails, and keep watching.

### Prerendering

`thane build --prod --prerender` writes each page with the content the app shows on it, so a browser paints the
page from its one file, before the app's script has arrived, and a crawler that runs no JavaScript reads it.

```bash
thane build --prod --prerender
```

or, in the config file, `"commands": { "build": { "prod": true, "prerender": true } }`. `thane serve --prod
--prerender` serves the prerendered build. `--prerender` without `--prod` stops `thane build` and `thane serve` with
an error, because only a production build writes a page for each route. `thane dev` leaves a config file's
`prerender` aside.

- **Which pages.** Every page a production build writes: the page of each route without parameters
  (`about/index.html` for `/about`), or the one page of an app without routes. A route with a parameter has no
  page of its own. The build writes the page without content as `200.html`: set it as the host's fallback for the
  paths that have no file. A host that falls back to `index.html` works too: that page holds the content of `/`,
  and stays hidden at any other path until the app has put the right page there.
- **How.** When the build is done, it opens each page in a browser of the machine, headless, waits until the
  page has come to rest, and reads what it shows. It uses Chrome, Edge or Chromium where each is usually
  installed, or the browser `THANE_BROWSER` names by its whole path (one installed on the machine, and not a file of
  the project), and fails when it finds none. Thane installs no browser.
  A page gets up to 20 seconds to come to rest; one that is still busy then is read as it is, and the log names
  what it was still loading. A dialog it opens
  (`alert()`, `confirm()`, `prompt()`) is closed at once, as Cancel would, and the log names it. A page that
  stops answering (a script that never ends) keeps the page the build wrote, the log says why, and the other
  pages are written.
- **A build asks no server.** The pages are served from the output folder on this machine, and the browser
  reaches nothing else, another server on this machine among it. What the app asks a server for with `fetch()` gets no answer, so a page is written as the
  app shows it while its data loads (the `loading` template of a `when()`), and the app loads the data in the
  user's browser as it does today. The build's log names each page that waited, and what for. A `fetch()` of a
  file of the output folder (a JSON file in `assets`) is answered, and what the app shows from it is in the
  page. Another site's script, stylesheet, font or image is not loaded while the page is read. A `WebSocket`
  that the page or one of its workers opens never connects, a service worker's registration never settles, and a
  shared worker never starts.
- **What a page holds.** The content; the styles of the components on it; each stylesheet of the site that the
  page links to and that is up to 64 KB, minified, in the place of its `<link>` (a larger one stays a file, and
  the log says so; so does a link that carries more than its address, such as an `id`, a `title`, a handler or
  a `media` other than `all` and `screen`, which a script or the browser may use); and a script of a few lines. Its head is the route's, as in any production build.
- **What the app does with it.** It mounts as on any page, and its own content takes the place of the page's in
  one step, so nothing is matched node by node and nothing can disagree. With routes, the shell is the app's own
  at once: its links, fields and buttons work while the first page's script loads, and what the page showed in
  the shell's `<router-outlet>` stays there until the first route's page is in. What the user typed, ticked or
  chose in a field meanwhile goes into the app's field, with the focus and the scroll position; a field the user
  only clicked into keeps the value the app has for it. A form submitted before the app has started is not posted
  to the server. A button clicked before then does nothing, as on any page whose script is still loading; a link
  works as a link.
- **What is not in the page.** A page the app leaves as it opens (a redirect, a guard that sends the user
  elsewhere), or on which it shows its `notFound` or `error` page (a guard that says no), keeps the page the
  build wrote, and the log names it. A page whose route had mounted no page yet when the build read it (a guard
  or a lazy page still waiting) is written with the shell the app shows, or keeps the page the build wrote when
  the app shows nothing, and the log says which. What only the
  user's browser knows (who is signed in, what `localStorage` holds) is not known to the build: each page is
  opened in a browser context of its own, with no storage or cookie another page left, so it shows the app as a
  first visit sees it, and the app shows the rest when it starts. A site with a Content-Security-Policy has to allow the page's
  inline styles, and its one inline script. The script is the same on every page of every build: allow it in
  `script-src` with `'sha256-afJzGhWAfhS8tRgXtMZt5NasInRBgriYf61BF9dmYTs='`.
- **What it costs.** An app built without the option holds none of this: its bundle is the same code as before
  the option existed. With it, the app's script grows by about 1.2 KB gzipped with routes and about 1 KB without,
  a build of a site of 14 pages takes 2 to 3 seconds longer, and each page grows by its content.

On a site of 14 pages with a stylesheet of 9 KB, the home page went from 2.3 KB to 22.5 KB (0.5 KB to 5.2 KB as
brotli), and its first contentful paint, over HTTP/2 from a cold cache, from 180 ms to 144 ms on a desktop and
from 1,592 ms to 1,024 ms on the slow mobile link and processor Lighthouse measures with
(`bun run bench:first-paint --app`, 30 and 20 loads of each).

### `thane serve`

Build the application and serve the output directory, rebuilding on changes. Unlike `dev`, it keeps `--prod`, so it serves a production build when asked to. A production build's files whose names carry the hash of their content (`main-k3jd92ls.js`) are sent to be cached for a year; every other file, `index.html` and the assets among them, is revalidated.

```bash
thane serve
thane serve --prod --port 8080
thane serve --prod --prerender
```

It is one command that runs the finished app. An address that is no file is a page of the app, and is answered with
`index.html`: so is one with a dot in it, `/users/jane.doe`, when a browser opens it. A script, an image or a `fetch()`
that asks for such a file gets a `404`. The last build that succeeded stays on while the next one runs, and after one
that fails. As the `npm start` of a project that is given its port, write `thane serve --prod --port $PORT`, and
`--host 0.0.0.0` where other machines are to reach it.

`thane serve --prod --prerender` builds, [prerenders](#prerendering) and serves the prerendered pages. `--prerender`
without `--prod` is an error.

### `thane check`

Report everything a build would, without building: the type errors, the [lint rules](lint-rules.md) and the template
compiler's errors. Nothing is written to the output directory.

```bash
thane check
thane check --json
```

Each diagnostic is printed once: where it is, what is wrong, what to write instead and the page that documents it.
The last line says how the check ended:

```text
src/pages/cart.ts:9:20 - error THANE417: `double` was read once from `count()` in setup and will not update.
  fix: Read `count() * 2` in the template, or make `double` a `computed`.
  docs: https://github.com/thanejs/thane/blob/master/docs/lint-rules.md#thane417
src/pages/cart.ts:12:9 - error TS2322: Type 'string' is not assignable to type 'number'.
Check failed with 2 errors.
```

It exits with status 1 when it found an error (`Check failed with 1 error.`, or `Check failed with 2 errors and 1
warning.` when it found warnings too), and with 0 otherwise. A check without an error always ends with the line
`Check passed.`; when it has warnings, the line before it counts them (`1 warning.`).

The type check reads every file the project's `tsconfig.json` includes. The lint rules and the compiler read the
files the entry imports (`--entry`), as a development build does, and a file with an error does not hide the
errors of the files it imports. For a project with more than one entry, run it once for each.

A type error always fails a check: `--no-strict-type-check` is a flag of the builds. `thane build`, `dev` and
`serve` run the same type check before they compile, and stop on what a check reports as an error
([`thane build`](#thane-build)).

#### `--json`

With `--json`, `thane check` prints one JSON object on a line for each diagnostic, and nothing else: a project
without one prints nothing. The exit status is the same. It is what a script, a CI step or an AI agent reads:

```jsonl
{"code":"THANE417","severity":"error","file":"src/pages/cart.ts","line":9,"column":20,"message":"`double` was read once from `count()` in setup and will not update.","fix":"Read `count() * 2` in the template, or make `double` a `computed`.","docs":"https://github.com/thanejs/thane/blob/master/docs/lint-rules.md#thane417"}
{"code":"TS2322","severity":"error","file":"src/pages/cart.ts","line":12,"column":9,"message":"Type 'string' is not assignable to type 'number'.","fix":null,"docs":null}
```

Every object has the same eight keys:

| Key              | Value                                                                                                              |
| :--------------- | :----------------------------------------------------------------------------------------------------------------- |
| `code`           | A Thane code (`THANE417`), a type error's TypeScript code (`TS2322`), or `BUILD` for an error of the bundler's own |
| `severity`       | `"error"` or `"warning"`, as [`lint`](#lint-severities) sets it. Only an error fails the check                     |
| `file`           | The file, from the working directory, with forward slashes. `null` when the diagnostic is about no file            |
| `line`, `column` | Where in the file as written, both counted from 1. `null` when the diagnostic is about the file as a whole         |
| `message`        | What is wrong                                                                                                      |
| `fix`            | What to write instead. `null` for a type error and for a `BUILD` error                                             |
| `docs`           | The link to the code's entry in [Lint Rules](lint-rules.md). `null` for a type error and for a `BUILD` error       |

A `BUILD` error is one the bundler reports itself, such as an import of a stylesheet that is not there. Every one
in the app is listed, in the order of the files. A module that is not there is one error, the type check's
(`TS2307`).

### `thane types`

Generate the hidden type files without building: `.thane/types/client.d.ts` (the `.css` import declarations) and, for each `defineRoutes()` table, the route types in `.thane/types/router/`.

```bash
thane types
```

## The Bun a Thane Builds With

Bun parses, bundles, splits and minifies what Thane's compiler emits, so another version of Bun can write another
app. Each version of Thane is therefore released for one version of Bun, the one its tests and measurements ran on:

```
$ thane --version
thane v0.3.0 (for Bun 1.5.0)
```

`thane check`, `build`, `dev` and `serve` stop on any other, older or newer, and say how to install the right one:

```
Thane 0.3.0 builds with Bun 1.5.0, and this is Bun 1.6.2.
```

A project made by `thane init` names that version as `engines.bun` in its `package.json`, where the `setup-bun`
action of a CI workflow and several hosts look for it. When you move a project to a later Thane, write the version
that `thane --version` prints there too.

A machine with Node and npm alone, such as a host that builds an app with them, gets Bun as a package of the project,
and `npm run build` finds it there. Without it, a script that runs `thane` ends in `env: 'bun': No such file or directory`:

```bash
npm install --save-dev bun@1.5.0
```

## CLI Options

| Flag                                             | Type            | Default                       | Description                                                   |
| :----------------------------------------------- | :-------------- | :---------------------------- | :------------------------------------------------------------ |
| `--prod`, `-p`                                   | boolean         | `false`                       | Production mode                                               |
| `--gzip`                                         | boolean         | `false`                       | Write a gzip (`.gz`) and a brotli (`.br`) file beside each HTML, JavaScript, CSS, JSON, SVG, text and XML file of the output, in any build |
| `--prerender`                                    | boolean         | `false`                       | With `--prod`: write each page with the content the app shows on it ([Prerendering](#prerendering)) |
| `--entry <path>`                                 | string          | `./src/main.ts`               | Entry point file                                              |
| `--out <dir>`                                    | string          | `./dist`                      | Output directory                                              |
| `--assets <dir>`                                 | string          | `./src/assets`                | Static assets directory copied into the output                |
| `--public <dir>`                                 | string          | `./public`                    | Folder copied to the root of the output (see below)           |
| `--html <path>`                                  | string          | `./index.html`                | Root HTML file                                                |
| `--config <path>`                                | string          | `./thane.config.json`         | Config file path (see below)                                  |
| `--port <number>`                                | number          | `4200`                        | Dev server port                                               |
| `--open` / `--no-open`                           | boolean         | `false`                       | Auto-open browser on dev start                                |
| `--host <addr>`                                  | string          | `localhost`                   | Dev server host (`0.0.0.0` for LAN access)                    |
| `--sourcemap` / `--no-sourcemap`                 | boolean         | `true` (dev) / `false` (prod) | Generate source maps                                          |
| `--analyze` / `--no-analyze`                     | boolean         | `false`                       | Write the bundler's metafile to `.thane/metafile.json`        |
| `--env-prefix <prefix>`                          | string          | `THANE_`                      | Env var prefix for automatic define injection                 |
| `--splitting` / `--no-splitting`                 | boolean         | `true`                        | Enable code splitting                                         |
| `--hash-file-names` / `--no-hash-file-names`     | boolean         | `true`                        | Content hashes in entry file names (a chunk always has one)   |
| `--drop-console` / `--no-drop-console`           | boolean         | `true`                        | Strip `console.*` calls from a production build. A development build keeps them, with or without the flag |
| `--drop-debugger` / `--no-drop-debugger`         | boolean         | `true`                        | Strip `debugger` statements from a production build. A development build keeps them, with or without the flag |
| `--base <path>`                                  | string          | `/`                           | Public base path for deployed assets                          |
| `--strict-type-check` / `--no-strict-type-check` | boolean         | `true`                        | Fail the build on a TypeScript type error                     |
| `--json`                                         | boolean         | `false`                       | `check`: one JSON object on a line for each diagnostic        |
| `--empty-out-dir` / `--no-empty-out-dir`         | boolean         | `true`                        | Empty the output folder before building (see below)           |
| `--legal-comments <mode>`                        | string          | `none`                        | Legal comment handling: `none`, `eof`, `linked`, `external`   |
| `--verbose`, `-V` / `--quiet`, `-q`              | boolean         | normal                        | Logging verbosity                                             |
| `--help`, `-h` / `--version`, `-v`               | boolean         |                               | Print the help text or the version, and exit                  |

Compile-time constant replacements (`define`) can only be set in the config file.

`--base` is a path that starts with `/`, or an address that starts with `http://` or `https://`, without spaces, quotes or
angle brackets: it is written into every page as the start of the scripts' addresses. Anything else stops the command.
`--analyze` writes the bundler's metafile (in esbuild's format) to `.thane/metafile.json` in the project, beside the generated types: it names every
source file of the project, and the output folder is what gets deployed.

### The Output Folder

A build empties its output folder (`--out`, `./dist` by default) before it writes, so that nothing of an earlier build
is left in it. Two rules keep that from removing anything else:

- A folder that holds the project, the folder the command runs in, an entry file, the HTML file, the assets folder,
  the public folder or your home folder is refused as the output folder, with `--no-empty-out-dir` too:
  `The output folder '.' holds the project, and a build empties its output folder. Give --out a folder of its own,
  such as ./dist.`
- A folder outside the project, and one that is a link, is built into and not emptied, and the build says so. It is
  emptied when `--empty-out-dir` is written on the command line: `"emptyOutDir": true` in the config file is the
  default, and does not reach outside the project.

`thane dev` empties the folder before its first build only.

### The Public Folder

Files that must sit at the root of the site, such as `robots.txt`, `sitemap.xml`, `favicon.ico`, `manifest.webmanifest` or
`.well-known/`, go in `./public` (or the folder `--public` names). Every build copies its contents, folders included, to the
root of the output, and `thane dev` copies a changed file and reloads the page. A file the build writes itself wins: an
`index.html` at the root of the public folder is not copied (the build writes `index.html` from `--html`, and warns), and a
route's own page replaces a file of the same path. When `--assets` is `./public`, there is no default public folder.

A link in the public folder or the assets folder is copied as the file it points at, when that file is in the
project. A link to a file outside the project, a link to a folder and a link to nothing are not copied, and neither
is a file that cannot be read: each is named in a warning, every other file is copied, and a production build that
is not being served then fails, with the count and the names of what is missing from its output.

### Flags That Take a Value

A value flag (`--entry`, `--out`, `--assets`, `--public`, `--html`, `--config`, `--port`, `--host`, `--base`, `--env-prefix`, `--legal-comments`) takes the next argument as its value. The rules are the same with or without a config file:

- When the next argument is missing or starts with `-`, the flag is bare and takes no value: `thane dev --host --open` sets `open` and a bare `--host`.
- A bare flag stands for its fallback, which overrides the config file: `--host` means `0.0.0.0`, `--port` `4200`, `--base` `/`, `--env-prefix` `THANE_` and `--legal-comments` `none`. `--entry`, `--out`, `--assets`, `--public`, `--html` and `--config` have none, and stop with an error when they are bare.
- `--port` accepts digits only. Anything else (`--port abc`, `--port 3000x`) stops with an error.
- Of a flag that is written twice, or a flag and its opposite (`--open --no-open`), the last one counts.

An unknown flag (`-prod`), or an argument that is neither a command nor a flag's value (`thane biuld`), prints a warning; the command then runs as if it were not there, so `thane biuld` runs `build`. `--help` and `--version` print and exit, whether or not a config file is present.

Colours in the output are switched off when it is not a terminal or when `NO_COLOR` is set, and forced on with `FORCE_COLOR=1`.

## Configuration File

Create a `thane.config.json` (or `thane.config.jsonc`, which allows comments) in your project root. Keys use camelCase and mirror the CLI flags:

```jsonc
{
  "entry": "./src/main.ts",
  "outDir": "dist",
  "port": 3000,
  "open": true,
  "define": { "__VERSION__": "\"1.0.0\"" },

  "commands": {
    "build": { "prod": true, "gzip": true, "analyze": true },
    "dev": { "port": 4200, "sourcemap": true },
  },
}
```

Use `--config <path>` to load a file from somewhere else; a path without a file stops the command. Relative paths in the file are resolved against the file's own directory.

A key that is not in the table below prints a warning and is ignored, with the key it most likely means (`Unknown key 'outdir' in thane.config.json is ignored; did you mean 'outDir'?`). So do an unknown command in `commands` and a section that is not an object. `$schema` is allowed. A file that is not valid JSON stops the command, with its path and what is wrong in it (`Invalid config file at …/thane.config.json: Expression expected.`).

| Config key                                                                                                     | CLI flag                                                           |
| :------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------- |
| `entry`                                                                                                        | `--entry`                                                          |
| `outDir`                                                                                                       | `--out`                                                            |
| `assetsDir`                                                                                                    | `--assets`                                                         |
| `publicDir`                                                                                                    | `--public`                                                         |
| `html`                                                                                                         | `--html`                                                           |
| `hashFileNames`, `dropConsole`, `dropDebugger`, `strictTypeCheck`, `emptyOutDir`, `legalComments`, `envPrefix` | Same name in kebab-case (`--hash-file-names`, `--drop-console`, …) |
| `prod`, `gzip`, `prerender`, `port`, `open`, `host`, `base`, `sourcemap`, `analyze`, `splitting`               | Same name                                                          |
| `define`, `lint`                                                                                               | _(config only)_                                                    |

### Lint Severities

`lint` sets how each [lint rule](lint-rules.md) and [THANE419](lint-rules.md#thane419) is reported, by its code: `"off"` leaves it
out, `"warning"` shows it without stopping the build, and `"error"` stops the build. What the compiler itself
reports is always an error: the template codes THANE006 to THANE018, and THANE404 for a ternary, an `&&` or a
`.map()` of templates. [`thane check`](#thane-check)
reads it as a build does: a warning does not fail the check, and an error does.

```jsonc
{
  "lint": {
    "THANE411": "off", // this project mounts on one target twice on purpose
    "THANE423": "warning", // loads written by hand are being moved to async computeds: show them, and build
    "THANE424": "error", // a fetch that is not cancelled with its run stops the build
  },
}
```

The codes `lint` sets are those of the lint rules, THANE419, THANE437 and THANE438: THANE400, THANE403 to THANE405,
THANE408, THANE409, THANE411 to THANE415, THANE417 to THANE424 and THANE427 to THANE438. Any other key stops the command with
an error that names it and lists these codes. The compiler's own errors, of a template (THANE006 to THANE018), of
an action (THANE425) and of an async computed (THANE426), and the build's (THANE200, THANE202, THANE203) cannot be
set: what they report would not be compiled correctly. A severity other than those three prints a warning and is
ignored.

Every rule and error is printed as where it is, what is wrong, what to write instead and a link to its entry:
see [How a Diagnostic Reads](lint-rules.md#how-a-diagnostic-reads).

### Precedence

Options are resolved in this order (highest wins):

1. CLI flags
2. Per-command overrides (`commands.build`, `commands.dev`, etc.)
3. Top-level config file values
4. Built-in defaults

### Per-Command Overrides

The `commands` object lets you set different options for each CLI command (`build`, `dev`, `serve`, `types`, `check`):

```jsonc
{
  // Shared defaults
  "entry": "./src/main.ts",

  "commands": {
    "build": { "prod": true, "gzip": true },
    "dev": { "port": 3000, "open": true },
    "serve": { "port": 8080 },
  },
}
```

## Environment Variables

Environment variables prefixed with `THANE_` (or your custom `--env-prefix`) are automatically injected as compile-time constants. An empty prefix is refused: every variable of the machine that builds, its keys and tokens among them, would be readable by the bundle.

```bash
THANE_API_URL=https://api.example.com thane build
```

In your code:

```typescript
// Replaced with its value when the app is built
const apiUrl = import.meta.env.THANE_API_URL ?? '';
```

- Its type is `string | undefined`: a variable that was not set as the app was built is `undefined`.
- Write the whole name. `import.meta.env` itself is an empty object, so `const { THANE_API_URL } = import.meta.env`
  gives `undefined`.
- `thane dev` and `thane serve` build the app too, and read the variables as they start.
- The value stands in the script that every visitor downloads: an address may, a secret may not.

← [Back to Docs](README.md)
