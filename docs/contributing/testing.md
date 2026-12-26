# Testing

## Everything

```bash
bun run verify
```

What a change has to pass, in this order: the format check, the build, the benchmark example built from the packed
package, `thane check` on every app of the repository, the unit tests and the end-to-end tests. The sections below
are its parts.

## Unit Tests

Run all unit tests under `src/` using Bun's built-in test runner:

```bash
bun run test
```

### The Docs Check

One of them, `src/compiler/testing/docs-check.test.ts`, reads `README.md`, every page under `docs/`, and the guide
for agents (`AGENTS.md`), and fails when a page and the compiler disagree:

- Every fenced `ts` or `typescript` block has to pass the lint rules and the template compiler. A block is
  checked as what it is: a file, the content of a template (it starts with markup or `${`), or the members of an
  object (it starts with `key:`). Where a block leaves something out, write a comment, not `...`.
- A block that shows a mistake on purpose has the code it is reported with on the line above its fence, and
  fails the check when the build no longer reports it. Keep the mistake and the correct form in separate
  blocks, so that the correct form is checked as well:

  ````markdown
  <!-- fails: THANE403 -->
  ```typescript
  let header = html`<header>Title</header>`;
  ```
  ````

- Every `THANE` code a page names exists in `src/compiler/errors.ts`, and every code there is named by a page.
- Every code has an entry in `docs/lint-rules.md`: a heading that starts with the code, under the anchor a
  diagnostic's `docs:` line links to (`<a id="thane403"></a>`, a blank line, then `## THANE403 — …`).
- Every name a block imports from `thane` or `thane/router` is exported, and every export has an entry in
  `docs/api-reference.md`.
- A page that gives the number of lint rules gives the number registered in
  `src/compiler/plugins/thane-linter/rules/index.ts`.

### The Pages That Are Run

Two pages hold whole files, which the test suite builds with their types.

`docs/reactivity-rules.md` is the numbered rules. Each example there is a project of its own:
`src/compiler/testing/reactivity-rules.test.ts` runs the build's check on it and compares what is printed with the
`text` block under the example, or expects nothing when there is none. A new diagnostic code is the code of a rule
on that page, or is listed in that test as a rule of form.

`AGENTS.md` is the guide the package ships for coding agents. Its examples are one app, each `ts` or `css` block the
file its first line names. `src/compiler/testing/agents-guide.test.ts` builds that app, and fails when:

- the app does not pass the check with nothing reported;
- a code of `src/compiler/errors.ts` has no line in the guide, with what to write instead, and is not in the test's
  list of rare ones;
- an export of `thane`, a function of `thane/router`, a kind of binding, a directive or an event modifier is not
  written in it;
- the files and scripts it gives a project are not the ones `thane init` writes, or the Bun it names is not the one
  this Thane builds with;
- its `server.js`, which the test runs beside a built app, answers a page, a script, an asset or a path outside the
  output folder wrongly;
- the skill, `skills/thane/SKILL.md`, has another text: `bun scripts/skill.ts` writes it from the guide;
- the guide is longer than 3,000 words. An agent reads it whole before every task, so what is added to it takes
  the place of something.

A change that adds or changes a form changes both pages in the same commit. `thane init` copies the guide into a
new project, and `bun run check:exports` finds both files in the packed tarball.

### ReactiveScript's Rejected Programs

`docs/benchmarks/reactivescript-scenarios.md` says what Thane does with each program that ReactiveScript's checker
refuses. Its fixtures are the files of `src/compiler/testing/reactivescript-scenarios/`, one for each scenario, and
a section there is one program:

- one that the build refuses holds the port and what the build prints for it;
- one that builds names its port, a file of `e2e/scenarios-app/ports/`, which `e2e/tests/scenarios.spec.ts` runs.
  The test of a port that misbehaves asserts what would be right and is marked `test.fail()`;
- one that Thane has nothing to write with says what is missing.

`src/compiler/testing/reactivescript-scenarios.test.ts` builds every port, and fails when the build prints
something else, when a port has no test or the wrong mark, or when the page's table and counts are not those of
the fixtures. A change that makes the build refuse a port moves it: its file leaves the app, its test leaves the
spec, and its section gets the port and the output.

### The Shape of a Diagnostic

`src/compiler/testing/diagnostic-shape.test.ts` holds a fixture for every place the compiler reports from, and
fails when a diagnostic has no `fix`, when its message or its fix is not one sentence of at most 160 characters,
or when a place has no fixture. It finds the places by reading the compiler's source for `new TemplateError(…)`,
`report(…)`, `problem(…)`, `fail(…)`, `drop(…)` and `createDiagnostic(…)`, so a new one needs a fixture there. A
diagnostic says what is wrong in one sentence that names what it is about as the file writes it, and what to
write instead in another; source text it quotes goes through `snippet()`, which cuts it short.

## E2E Browser Tests

E2E tests use [Playwright](https://playwright.dev/) and run across Chromium, Firefox, and WebKit.

```bash
# Install Playwright browsers (first time only)
bunx playwright install

# Run E2E tests
bun run e2e:test

# Run headed (visible browser)
bun run e2e:test:headed

# Run with Playwright UI
bun run e2e:ui

# The same, with a trace of every test
bun run e2e:ui:trace
```

E2E tests live in `e2e/tests/` and cover rendering, directives, routing, route heads, component lifecycle, the hardening probes (one per fixed defect), the findings probes (one per reactivity finding; an open one is an expected failure), the ports of ReactiveScript's rejected programs that build, the dev server's error relay and hot updates, pages built with `--prerender`, and the cart example app. Each app is built twice, for development and with `--prod`: the development builds run in the three browsers, the production builds in Chromium. The three prerendered apps (a site with a shell and routes, an app without routes, and routes mounted alone) are built once, with `--prod --prerender`, by the Chromium the tests run in, and run in the three browsers. The hot update and error relay tests run in Chromium only.

## Performance Benchmarks

The `bench/` folder holds a self-contained version of the js-framework-benchmark CPU and memory
benchmarks for comparing one Thane change against another. It needs Google Chrome installed.

```bash
# Capture a baseline, make a change, then compare
bun run bench --label baseline
bun run bench --label my-change --interleave baseline
bun run bench:compare baseline my-change
```

Three more tools answer what the traces cannot:

```bash
bun run bench:same baseline my-change          # the same code under other minified names? Then there is nothing to measure
bun run bench:micro baseline my-change         # script time alone, to under a percent
bun run bench:first-paint baseline my-change   # when the page first paints, over 50 cold loads of each
bun run bench:first-paint --app a=dist-a b=dist-b --slow   # when any built app's content shows, slowed as Lighthouse slows it
bun run bench:first-paint --app a=dist-a b=dist-b --slow --latency 150 --http2   # the same over HTTP/2, as a static host serves an app of many files
```

See [bench/README.md](../../bench/README.md) for the workflow and how to read the results.

## The Defect Benchmark

`bench/defects/` gives a coding agent the same brief in React 19, Solid 2.0, Angular 22, ReactiveScript and Thane,
runs what it built against hidden tests, and counts the ones that fail by the kind of defect. It installs each framework's
packages in a folder of its own and drives the Chromium that Playwright bundles. It is not part of
`bun run verify`.

```bash
# Each arm's packages, once. Thane is packed from ./dist: run it again after a build that changed Thane
bun bench/defects/harness/setup.ts

# Every reference app passes every test, and every naive draft passes the visible tests and fails the hidden ones
bun bench/defects/harness/validate.ts
```

Run the second after a change to a spec, a test or the harness, and after a change to Thane that could change what
the Thane references do. [bench/defects/README.md](../../bench/defects/README.md) has the method, the commands
and what counts as a run; the results are [a page of the docs](../benchmarks/defects.md).

`bun bench/defects/harness/sizes.ts` builds a counter and every reference app minified and prints what each
ships. Its figures are the size tables of [the comparison page](../comparison.md#size): run it after a change
that could change what a Thane app bundles, or after a change of an arm's pinned versions, and bring the page's
tables up to date.

## Package, Size and Output Checks

```bash
# thane check on every app of the repository: the e2e apps, the benchmark harness, the benchmark example, the store example
bun run test:apps

# thane types in each of those folders: the hidden type files an editor reads
bun run types:apps

# The package entries export exactly the documented names (packs and installs the package)
bun run check:exports

# Runtime and app sizes, raw and gzip; --json <file> saves a report, --compare <file> diffs one
bun run size

# Compiled-output snapshots of every build-through fixture and app, dev and prod
bun run snapshot:output --out .tmp-snap-before
bun run snapshot:output --out .tmp-snap-after
bun run snapshot:compare .tmp-snap-before .tmp-snap-after

# For a change to the runtime: the statements that differ between the two sets, minified names aside
bun run snapshot:statements .tmp-snap-before .tmp-snap-after
```

A refactor that should not change the compiled output is checked with two snapshots, one before and one after. Run `bun run test:benchmark` once in a fresh checkout first: the snapshot set includes the benchmark example, which builds from its installed package. `.tmp-*` folders are ignored by git.

## Formatting

```bash
# Check formatting
bun run format:check

# Auto-fix formatting
bun run format
```

---

← [Back to Contributing](README.md)
