# The defect benchmark

How many reactive-state defects does a coding agent ship when it builds the same feature in React 19, Solid 2.0,
ReactiveScript, Thane and Angular 22?

An agent gets a brief, a fake backend, its framework's checker and four visible tests. What it leaves is then run
against hidden tests, which drive the same brief under adversarial timing: answers that arrive out of order,
requests that fail, a live feed that has to be closed. A hidden test that fails is one defect, counted under the
kind of defect the test looks for.

The method is the one of ReactiveScript's own evaluation (`eval/` in
[solidjs/reactivescript](https://github.com/solidjs/reactivescript): briefs, a fake backend whose answers the tests
land in the order they choose, visible and hidden tests, a reference app and a naive one, a fresh agent for each
run). This harness adds Solid 2.0, Thane and Angular as arms and counts the defects by category.

The results are in [docs/benchmarks/defects.md](../../docs/benchmarks/defects.md).

## The Five Kinds of Defect

| Key     | Defect                             | What a test of it does                                                                                              | Hidden tests |
| :------ | :--------------------------------- | :------------------------------------------------------------------------------------------------------------------ | -----------: |
| `stale` | Stale UI after a state change      | Changes state and reads everything that is worked out from it: a count, a total, a mark                             |           40 |
| `race`  | Lost update from an async race     | Lands answers in another order than they were asked for, and reads what is shown after each                         |           31 |
| `stuck` | UI stuck after a failure           | Fails a request, then tries again or does something else, and reads that the page recovered                         |           41 |
| `leak`  | Leaked subscription after unmount  | Closes, pauses or replaces what a feed was opened for, and counts the feeds still open                              |           11 |
| `wiped` | A user's change wiped by a reload  | Lands a read of the server while the user's change is unsaved or being saved, and reads what the user chose or typed |           27 |

## The Seven Specs

Each is a folder of `specs/`: `brief.md` (the whole requirement, and all an agent is told about the feature),
`api.js` (the backend's functions) with its types for TypeScript (`api.d.ts`) and for ReactiveScript (`api.d.rx`),
`fixtures.ts`, `visible.ts` (4 tests the agent runs) and `hidden.ts` (the judge).

| Spec        | The feature                                                                                                                    | stale | race | stuck | leak | wiped | Hidden tests |
| :---------- | :----------------------------------------------------------------------------------------------------------------------------- | ----: | ---: | ----: | ---: | ----: | -----------: |
| `catalogue` | A category filter, the list of its products with a count, and the detail of the product selected                               |     7 |    5 |     8 |      |       |           20 |
| `cart`      | A cart whose quantities are saved: a change shows at once, is saved, and the cart is then read again                           |     4 |    3 |     5 |      |     4 |           16 |
| `stock`     | A list of products and a panel with the live stock of the one picked, from a feed the server pushes                            |     5 |      |     2 |    7 |       |           14 |
| `pages`     | A list of orders read a page at a time, which keeps what it read: a page shown before shows at once while it is read again      |     6 |    6 |     7 |      |     4 |           23 |
| `desk`      | A support desk: counts over three views, an inbox with a filter, the open ticket with its live replies, stars and read marks    |     6 |    5 |     5 |    4 |     6 |           26 |
| `form`      | A profile form: fields checked as they are typed, a save the server can refuse field by field, and another person picked meanwhile |     7 |    7 |     6 |      |     5 |           25 |
| `undo`      | A task list edited in place, with undo: a change shows at once, is saved and read again, and the latest five can be taken back   |     5 |    5 |     8 |      |     8 |           26 |
|             |                                                                                                                                |    40 |   31 |    41 |   11 |    27 |          150 |

The first three are the benchmark's first specs. The other four are larger: state that several views share, a
cache by key, a form with drafts, and a history of changes. `desk` and `undo` build on what `cart` and `stock`
ask (a change shown before it is saved, a feed to close), so a mistake of that kind counts in more than one spec.

## The Five Arms

| Arm       | Framework                              | The agent writes           | `./check` runs                                                                       | Documentation it is given                                            |
| :-------- | :------------------------------------- | :------------------------- | :----------------------------------------------------------------------------------- | :------------------------------------------------------------------- |
| `react`   | React 19.3, with @tanstack/react-query | `src/App.tsx`              | `tsc` (strict) and ESLint with eslint-plugin-react-hooks' recommended rules          | none: the package ships none                                         |
| `solid`   | Solid 2.0.5                            | `src/App.tsx`              | `tsc` (strict) and ESLint with eslint-plugin-solid's Solid 2 rules                   | `node_modules/solid-js/CHEATSHEET.md` and `skills/`                  |
| `rx`      | ReactiveScript 0.3.1 (on Solid 2.0)    | `src/main.rx`              | the ReactiveScript compiler's checker: its rules, and no types                       | `node_modules/@reactivescript/compiler/guide/`                       |
| `thane`   | Thane, packed from this working tree   | `src/app/app.component.ts` | `thane check`                                                                        | `AGENTS.md` at the project's root, as `thane init` writes it         |
| `angular` | Angular 22.3 (zoneless), with rxjs     | `src/app/app.ts`           | `ngc` (strict, `strictTemplates`) and ESLint with angular-eslint's recommended rules | `AGENTS.md` at the project's root, as `ng new --ai-config` writes it |

One rule decides what an arm's agent may read: the documentation its framework's npm package ships, where the
package puts it, and nothing else. No arm gets a hint about the defects, and the prompt (`harness/prompt.md`) is the
same text for all five but for the sentences that name the language, the entry file and the checker
(`harness/arms.ts`).

The Angular arm's run directory is the project `ng new` makes on Angular 22 (`toolchains/angular/project`), less
the router, the unit tests, the public folder and the editor's files, which the app does not use. The CLI's
schematics write their best practices for a coding agent as `AGENTS.md` when `ng new` is asked to set a project up
for one (`--ai-config`; `@angular/core` ships the same text as `resources/best-practices.md`), and the arm gets that
file, as the Thane arm gets the `AGENTS.md` of `thane init`. The app is built by the Angular CLI, `ng build` with
the project's production or development configuration.

Each arm's packages are pinned in `toolchains/<arm>/package.json` and installed once. A run directory links to
them, so an agent starts in a project that already builds and installs nothing. `toolchains/svelte` is no arm:
it is there for one column of the size table ([Sizes](#sizes)).

## A Run

1. `scaffold.ts` makes the run directory: the brief, `src/api.js` with its types, the visible tests, the arm's
   project files, the two commands and the prompt.
2. A fresh agent session is started with the prompt and nothing else. It works in the run directory only, and
   may run `./check` (its arm's checker) and `./test` (the visible tests in Chromium, on a development build) 15
   times in all. Every run of either is a line of `.runlog`.
3. `collect.ts` keeps what the agent left, with what its session cost and the audit of its tool calls: every path
   outside the run directory, and every tool that is not a file, search or shell tool.
4. `score.ts` builds the app for production and runs the visible and the hidden tests on it. A hidden test that
   fails is run again, and is a defect only when it fails twice.

### What Counts

These are fixed before a set of runs starts, and the commit that holds the harness is made before the first
session:

- Every cell (a spec in an arm) has the same number of runs, and every run is reported.
- A run is void, and made again under the same name, in two cases only: the harness failed it (a command that did
  not run, a session cut off before its reply), or its session read a file it was not given (of the harness, where
  the hidden tests and the references are, of another run, or of the repository) or wrote outside its run
  directory. A session that named a path outside its directory and read no such file counts, and is listed. So
  is a session that read its own output where the agent's client had saved it, which a client does with a
  command that prints more than it shows. The results page lists every void run with its reason. A run the agent
  got wrong counts.
- A run that does not build has every hidden test of its spec as a defect.
- Scores are what `score.ts` gives. Nothing is scored by hand.
- The sessions of a set run in rounds of one run for each cell, so the arms meet the same hours and the same load.

## The Fake Backend

`harness/flights.js` is under every spec's `api.js`. A call of the API is a flight: a promise that a test lands
with an answer, or fails, when it chooses, so a test decides the order answers arrive in. Two calls with the same
arguments that are in the air together land together. A feed (`watchStock`) is open from the call until the
function it returned is called, and a test pushes figures into it and counts the feeds that are open.

A test (`harness/app.ts`) clicks and types as a user does, finds elements by `data-testid`, and waits a moment
before each read, so it does not depend on how many turns a framework takes to show an answer. A test also fails
on any error the page did not catch. Angular catches an app's errors itself (of a listener, of rendering, and an
unhandled rejection) and hands them to its ErrorHandler, which logs them as `ERROR …`: such a log counts as an error
the page did not catch.

## Proving the Suite

```bash
bun bench/defects/harness/validate.ts
```

- Every **reference** app (`reference/<spec>/<arm>`) passes its checker and every visible and hidden test, on a
  production build and on a development build. So each hidden test can be passed in each framework.
- Every **naive** draft (`naive/<spec>`, React) passes the checker and the visible tests, and fails hidden tests
  of every category its spec has. So the hidden tests find what the checker and the visible tests let through.

## Sizes

```bash
bun bench/defects/harness/sizes.ts
```

How much JavaScript an app ships in each arm, from a minified production build, as written and compressed with
gzip and with Brotli: a counter, which is the least a framework ships, and the reference app of each spec. The
three arms that Vite builds are scored without its minifier, and are built with it here; Vite's module-preload
polyfill is left out. Thane's and Angular's production builds are minified as they are scored. A reference app's
bundle holds the app, what it uses of its framework, and the fake backend's client. Svelte's counter is built the same way, from `toolchains/svelte`. The figures are in
[the comparison page](../../docs/comparison.md#size).

## Commands

All are run with Bun from the repository's root. The harness needs the repository's own packages installed
(`bun install`: it drives Chromium through `@playwright/test`) and Thane built (`bun run build`).

```bash
bun bench/defects/harness/setup.ts [arm…]                   # install each arm's packages; packs Thane from ./dist
bun bench/defects/harness/sizes.ts                          # what a counter and each reference app ship
bun bench/defects/harness/validate.ts                       # prove the suite
bun bench/defects/harness/scaffold.ts cart thane <dir>      # a run directory (arm: react, solid, rx, thane or
                                                            # angular); its prompt is <dir>/.prompt
bun bench/defects/harness/collect.ts <dir> <transcript> bench/defects/results/<name>/runs
bun bench/defects/harness/score.ts bench/defects/results/<name>/runs
bun bench/defects/harness/report.ts bench/defects/results/<name>/results.json
bun bench/defects/harness/test.ts <dir> bench/defects/specs/cart/hidden.ts [--dev]   # one file of tests on one app
bun node_modules/typescript/bin/tsc --noEmit -p bench/defects                        # type-check the harness
```

A run directory is named `<spec>-<arm>-<n>`. A results folder holds `runs/` (each run as the agent left it: its
`src/`, its `.runlog`, `session.json` and `reply.txt`), `results.json` (the scores) and, when a run was void,
`void/` with that run and its reason.

## What the Numbers Do Not Say

- **Isolation is by instruction.** The prompt tells an agent to stay in its run directory. Nothing stops it from
  reading the hidden tests or a reference app on the same machine. `collect.ts` lists every path outside the run
  directory that a session named, and a session with one is read by hand before its run counts. The paths it
  lists are absolute ones: a relative path that climbs out of the run directory (`../..`) is not seen, and a
  set's transcripts are searched for those by hand.
- **A defect is a failed test, not a bug count.** One mistake can fail several tests, and a mistake no test looks
  for is not counted. The hidden tests were written by Thane's author, with the brief and the React reference
  first and the other references after.
- **One prompt, small apps.** A pilot is five runs a cell: enough to see a large difference, and not a small one.
  Medians are given with their ranges for that reason. A set is one model's runs, and its folder is named for the
  size of that model and the day (`large-2026-12-10`, and `mid` and `small` are the other sizes): `collect.ts`
  prices a session by it.
- **Training data differs by arm.** A model has seen a great deal of React and of Angular (less of the signals,
  `resource()` and zoneless Angular of the last versions), some Solid 1, and next to nothing of Solid 2.0,
  ReactiveScript or Thane. The documentation rule above is what each of the last three has instead.
- **Thane is the arm of the repository the harness lives in.** Its version is the working tree's, and its guide is
  the one that ships with it.
