# Thane for Agents

An AI coding agent has read a great deal of React and next to nothing of Thane. Thane is built for that reader:
one short guide that holds every form the compiler accepts, one command that says whether the work is right, and
build errors that carry their own fix. This page is for the people who put an agent to work on a Thane app: what
the agent is told, what the build guarantees, and what the agent will get wrong on the way.

## The Guide: `AGENTS.md`

The guide is one file of under 3,000 words. It is in three places, with the same text:

| Where                              | How it gets there                                                                      |
| :--------------------------------- | :------------------------------------------------------------------------------------- |
| `AGENTS.md` at the root of the app | [`thane init`](cli.md#thane-init) writes it, under a line that names the Thane version |
| `node_modules/thane/AGENTS.md`     | The package ships it                                                                   |
| The skills folder of the agent     | `npx skills add timlouw/thane` puts it into a project, as a skill                      |

An agent that reads `AGENTS.md` at the root of a project, as most do, has the guide before it writes a line. The
skill is for a folder that has no Thane in it yet, where an agent is to start the app: without it the agent begins
in the package's code. When
the app moves to a later Thane, copy the package's file over the one at the root.

What is in it:

- **One app, in the forms the compiler accepts.** A store that loads from an API, a component, its stylesheet, routes,
  a list with its filter in the address, a page by id with its own title, a page for what is not found and one for
  what failed, a shell and `main.ts`, and a sentence for what they have no use for, so that every export, every kind
  of binding, both directives and every event modifier is written in the guide. An agent copies the form nearest to
  what it needs. The guide says why in its second paragraph: another form is most likely a build error.
- **How it behaves** where an agent would otherwise read Thane's source: when a load runs, when a page is mounted
  again, which styles reach where.
- **How to start, run, build and publish a project,** with npm alone too: its files and scripts, `thane serve --prod`
  for the finished app, and that an app needs no server of its own. For one that does, a whole one of twenty lines.
- **The exact types** that an agent would otherwise look up in the package: an async computed's and an action's
  methods, what `route` holds, the search parsers, the fields of a page's head.
- **The diagnostics an agent meets, a line for each code**, with what was written and what to write instead. The rare
  ones are not in it: their message says as much.
- **What differs from React**, in a sentence: no JSX, no hooks, no classes, and a setup that runs once.
- **How to check the work:** `thane check`, until it ends with `Check passed.`

The guide cannot fall behind the compiler. The test suite builds the app in it, and fails when a diagnostic code
has no line in it and is not listed as a rare one, when an export, a kind of binding, a directive or an event modifier
is not written in it, when the skill's text differs, when its project is not the one `thane init` writes, when its
server answers wrongly, or when it is longer than 3,000 words
([The Pages That Are Run](contributing/testing.md#the-pages-that-are-run)). An agent reads it whole before every task,
so what is added to it takes the place of something.

## What Is Guaranteed

**If it builds, it updates.** In most frameworks a reactive mistake builds, runs, and shows a page that is right
until the state changes. In Thane the build refuses the mistakes it can read, each with a code and a fix:

| The mistake                                                                  | What the build reports                                                 |
| :--------------------------------------------------------------------------- | :--------------------------------------------------------------------- |
| A signal read into a setup variable, and the variable shown                  | [THANE417](lint-rules.md#thane417)                                     |
| A signal shown, passed or tested without its call                            | [THANE414](lint-rules.md#thane414)                                     |
| An array or an object that a signal holds, changed in place                  | [THANE434](lint-rules.md#thane434)                                     |
| A template that is a value when the code runs: a computed's, a function's    | [THANE403](lint-rules.md#thane403)                                     |
| A computed that writes a signal, or a write to a computed                    | [THANE418](lint-rules.md#thane418), [THANE419](lint-rules.md#thane419) |
| A conditional or a list written as a ternary, `&&` or `.map()` of templates  | [THANE404](lint-rules.md#thane404)                                     |
| Loaded data shown with no sign of its failure                                | [THANE420](lint-rules.md#thane420)                                     |
| A save whose failure nothing reads                                           | [THANE421](lint-rules.md#thane421)                                     |
| A write after an `await` from a value read before it                         | [THANE422](lint-rules.md#thane422)                                     |
| A signal written in `.then()` or after an `await`, outside an action         | [THANE423](lint-rules.md#thane423)                                     |
| A load written in an action, and kept in a signal                            | [THANE436](lint-rules.md#thane436)                                     |
| A link to a path that no route has                                           | [THANE437](lint-rules.md#thane437)                                     |
| A component styled by a class it does not have                               | [THANE438](lint-rules.md#thane438)                                     |
| A cleanup returned from an effect, which nothing would run                   | [THANE428](lint-rules.md#thane428)                                     |
| A type error of any kind                                                     | Its TypeScript code, and the build stops                               |

The whole list is [Reactivity Rules](reactivity-rules.md): numbered rules, each with an example that builds and one
the build refuses, and the test suite builds every example. Where a signal is read through a helper, a prop or a
function of another file, the compiler follows it by its type, so the forms that build do update.

What the build does not promise:

- **What only a running app shows.** Six mistakes cannot be read from the code. A development build reports each
  as it happens, with an error that starts with `[thane]`
  ([What Only a Running App Shows](reactivity-rules.md#what-only-a-running-app-shows)).
- **What is still open.** [Known Limitations](known-limitations.md) lists what builds and misbehaves today.
- **What the app is meant to do.** A build that passes says the page follows its state. Whether that state is the
  right one is for tests.

## How an Agent Checks Its Work

One command, after every change:

```bash
thane check
```

It reports everything a build would (type errors, the lint rules, the template compiler's errors) and builds
nothing. Each diagnostic says where and what is wrong, and one with a code of Thane's says what to write instead:

```text
src/pages/cart.ts:9:20 - error THANE417: `double` was read once from `count()` in setup and will not update.
  fix: Read `count() * 2` in the template, or make `double` a `computed`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane417
Check failed with 1 error.
```

The agent does what the `fix:` line says and runs it again. The work is done when the last line is `Check passed.`
and the exit status is 0. (With warnings and no error the last line is the same, the line before it counts the
warnings, `1 warning.`, and the status is 0 as well.) A harness or a CI step reads the same diagnostics as JSON, one object on a line for each,
from [`thane check --json`](cli.md#--json).

Three things keep that loop short:

- **The fix is in the message.** No diagnostic of Thane's sends the agent to a page to find out what to write. A type
  error is TypeScript's own message, with its `TS` code and no `fix:` line.
- **One way to write each thing.** A second form is not another way that also works: it is an error that names
  the first.
- **A type error fails the build.** `thane build`, `dev` and `serve` run the same check before they compile, so
  an agent cannot ship past one.

## What an Agent Brings from React

An agent's first draft of a Thane component is often React under other names. The build refuses each habit below,
by a rule or by its types, so the first `thane check` turns the draft around:

| The React habit                                      | In Thane                                                                |
| :--------------------------------------------------- | :---------------------------------------------------------------------- |
| JSX, `className`, `onClick`, `defaultValue`          | An `html` template, `class`, `@click` and `value` (THANE006)           |
| `Hello {name}`                                       | `Hello ${name()}` (THANE433)                                           |
| `key={item.id}`, `ref={input}`                       | `{ key: 'id' }` of the `repeat()`, and `<input ${input}>` (THANE006)   |
| `<Badge count={n} />`                                | `${Badge({ count: n() })}`: a component is a call (THANE009)            |
| `<div />`, `<>…</>`                                  | `<div></div>`, and elements side by side (THANE009)                     |
| `cond && 'text'`                                     | `cond ? 'text' : ''`: a text binding shows `false` (THANE404)           |
| `useState`, and a component that runs again          | `signal()`: `count()` reads, `count(1)` writes, and the setup runs once |
| `const double = count * 2` in the component's body   | `computed(() => count() * 2)`, or the read in the template (THANE417)   |
| `cond ? <A /> : <B />`, `cond && <A />`              | `when(cond, A, B)`, `when(cond, A)` (THANE404)                          |
| `items.map((item) => <li />)`                        | `repeat(items(), (item) => …, { key: 'id' })` (THANE404)                |
| `useEffect` that fetches and sets state              | `computed(async (signal) => …)`: the newest run wins (THANE423)         |
| `return () => cleanup()` from an effect              | `onCleanup(cleanup)` in it (THANE428)                                   |
| `list.push(item); setList(list)`                     | `list([...list(), item])` (THANE434)                                    |
| A save in a handler, with `try`, `catch` and a flag  | `action(async …)`, with `pending()` and `error()` (THANE423)            |

From Solid the habit is the pair: a Thane signal is one function, not a getter and a setter. From Lit it is the
class: a Thane component is a function, with no decorators and no shadow DOM.

## The Evidence

- [ReactiveScript's Rejected Programs, in Thane](benchmarks/reactivescript-scenarios.md): 75 programs that
  ReactiveScript's checker refuses, each written in Thane, built, and run when it builds.
- [The Defect Benchmark](benchmarks/defects.md): an agent builds the same features in React 19,
  Solid 2.0, Angular 22, ReactiveScript and Thane, and hidden tests count the defects. With `AGENTS.md` and
  `thane check` and nothing else, all 21 Thane sessions of the last full set passed every hidden test, and 10 of 12
  with a small model on the four harder features did. The page says what that shows and what it does not.
- [The Agent Framework Benchmark](benchmarks/agent-framework-benchmark.md): an agent builds a whole app from a
  written spec. All 18 Thane sessions passed its 54 tests. With the guide as it is now a session cost $3.09, where one
  with Astro cost $2.84, with Vue $3.07, with React $3.61, with SvelteKit $3.63, with Next.js $3.87, with Angular $4.57
  and with ReactiveScript $6.03. The Thane apps send 15 KiB of script, and those of Vue, the next that draw in the
  browser, 42.

← [Back to Docs](README.md)
