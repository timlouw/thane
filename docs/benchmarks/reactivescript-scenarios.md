# ReactiveScript's Rejected Programs, in Thane

[ReactiveScript](https://github.com/solidjs/reactivescript) is an experimental language that compiles to Solid 2.0
and refuses, before the code runs, the mistakes that Solid's development build warns about when they happen. Its
specification comes with scenarios. Each is a program, the frames it shows, and the variants of the program that
the checker refuses, each under the rule that refuses it.

Those rejected variants are a list of programs that somebody found worth refusing, and Thane's authors did not
write it. This page takes the ones about writes and about async values, writes each in Thane, and records what
Thane does with it:

- **Refused by the build**: `thane check` reports an error for the port.
- **Builds, and is correct**: the port builds with nothing reported, and when it runs, what ReactiveScript refuses
  the program for does not happen.
- **Builds, and misbehaves**: the port builds with nothing reported, and when it runs it throws or shows something
  wrong.

The scenarios are those of commit
[`bbe2a18`](https://github.com/solidjs/reactivescript/tree/bbe2a189aff1a36589d45a4d5b49c00e25757e6a/scenarios)
(2026-11-25). ReactiveScript is at 0.3 and its scenarios change often, so the counts are for that commit.

## The Result

|                        | Programs |
| ---------------------- | -------- |
| Refused by the build   | 34       |
| Builds, and is correct | 17       |
| Builds, and misbehaves | 8        |
| **Ported**             | **59**   |
| No equivalent in Thane | 16       |
| **In scope**           | **75**   |

Of the 34 that are refused, 26 are refused by a rule of Thane's own ([THANE417](../lint-rules.md#thane417) to
[THANE425](../lint-rules.md#thane425)), and 8 by the type check alone: a method that the value does not have, an
argument too many, a name that nothing declares.

Of the 8 that misbehave, 2 throw when the component is mounted, in every build; 1 throws in a development build
and goes wrong without a word in a production build; and 5 go wrong without a word.
[What Misbehaves](#what-misbehaves) has each of them.

## What the Numbers Say, and What They Do Not

- **A program that ReactiveScript refuses is not always a mistake in Thane.** Solid 2.0 holds the writes of an
  action until the action has finished, and several of ReactiveScript's rules are there because of it: a run
  cannot read what it has just written, and a second click reads the value from before the first. Thane holds no
  write. The six programs of S-infer-5 and S-infer-8 do in Thane what they read as, and that is why they are
  correct. The three of S-check-2 are correct for a reason of the same kind: an effect in Thane is not run again
  by what it writes itself.
- **A refusal is not always for ReactiveScript's reason.** S-infer-2 writes a signal, awaits, and writes it again.
  ReactiveScript refuses the first write, which it would hold. Thane shows the first write at once and refuses the
  second, because a write after an `await` belongs to an action ([AC-6](../reactivity-rules.md#ac-6)).
- **"No equivalent" is not a pass.** It says that Thane has nothing the program could be written with, so the
  mistake cannot be made in that form. [What Has No Equivalent](#what-has-no-equivalent) lists what is missing.
- **A port is one program.** It is the program as a Thane developer would write it, and another developer could
  write another. The ports are in the repository, with what the build prints for each.

## How a Program Was Ported

| ReactiveScript                                | Thane                                                               |
| --------------------------------------------- | ------------------------------------------------------------------- |
| `source x := 0`                               | `const x = signal(0)`                                               |
| `y = x * 2`, an equation                      | `const y = computed(() => x() * 2)`                                 |
| `source x = await fetch(…)`, `x = await …`    | an async computed, `computed(async (signal) => …)`                  |
| `x := 1` in a handler                         | `x(1)` in a function that `@click` is given                         |
| `action save() { … await … }`                 | `const save = action(async () => { … })`                            |
| an `action` that does not wait                | a plain function                                                    |
| `guess x := v`                                | `x.optimistic(v)`, which only an async computed has                 |
| `refresh x`, `affects x`                      | `x.reload()`                                                        |
| `errored fallback(e) { … } { … }`             | the `failed` template of `when(x, …)`, or a read of `x.error()`     |
| `fetch("key")`, which the scenario's frames answer | `ask('key')`, a promise that the test answers by its key       |

Where Thane's build asks for something that the scenario is not about, the port has it, so that the outcome is
about the scenario's own rule. An action in a port whose scenario is about a stale read has its `error()` shown,
because the build asks that of every action ([AC-4](../reactivity-rules.md#ac-4)).

A port that builds is run in Chromium, Firefox and WebKit on a development build, and in Chromium on a production
build. The test clicks where the scenario's frames run a handler, answers the questions that the frames answer, and
reads what the page shows.

## Which Programs

At that commit, 45 of ReactiveScript's 137 scenarios have rejected variants: 164 programs. 75 are in scope:

- every rejected program of the scenarios about the core, writes in handlers and actions, awaits, failures,
  optimistic values and stores (S-core-1, S-check-2, S-infer-1 to 8, S-action-1 and 2, S-await-1, S-catch-snapshot,
  S-destructuring, S-fail-1 to 3, S-flush-1, S-settled-1, S-guess-equation, S-store-2 to 4): 56 programs;
- of S-check-1, which has one program for each diagnostic of the checker, the 13 whose rule is about a write or an
  async value;
- the 6 programs of S-surface-1, S-region-1 and S-region-6, which the write and snapshot rules refuse.

The other 89 are about what Thane does not have, or about something other than writes and async values:

| What the programs are about                                              | Scenarios                      | Programs |
| ------------------------------------------------------------------------ | ------------------------------ | -------- |
| Modules and their declaration files                                      | S-module-1 to 4                | 27       |
| Server rendering and server functions                                    | S-server-3 and 4, S-sf-1 and 2 | 23       |
| Names, closures that outlive what they read, and a context, in S-check-1 | S-check-1                      | 10       |
| JavaScript habits that the parser names                                  | S-parse-hints                  | 9        |
| Contexts                                                                 | S-context-1                    | 7        |
| Styles and spread attributes                                             | S-surface-2, 3 and 5           | 6        |
| Unknown components, contexts and portals                                 | S-region-5, 7 and 8            | 3        |
| A reader outside a `loading on(…)` region                                | S-solid-16 and 19              | 3        |
| A context in an example app                                              | S-ai-feed                      | 1        |

## The Programs

A program is named by its scenario and its place among the scenario's rejected variants, and the second column is
what refuses it in ReactiveScript, as the scenario writes it.

| Program | ReactiveScript | The program | Thane |
| --- | --- | --- | --- |
| S-core-1.1 | `W-1` | An effect writes a computed. | refused (THANE419) |
| S-core-1.2 | `W-2` | A signal is written as a statement of the component's body. | builds, and is correct |
| S-core-1.3 | `C-1` | Two computeds each read the other. | builds, and misbehaves |
| S-check-1.2 | `CYCLE` | Two computeds read each other in branches that no run takes together. | builds, and misbehaves |
| S-check-1.3 | `CYCLE` | A cycle through `pre` of another equation. | no equivalent |
| S-check-1.4 | `PRE_OF_NON_REACTIVE` | `pre` of a function. | no equivalent |
| S-check-1.5 | `ROW_NARROWER_THAN_INFERRED` | An async value is declared with a type that leaves out that it may still be loading. | refused by the type check (TS2322) |
| S-check-1.8 | `ARGUMENT_COUNT` | A function that takes one argument is called with two. | refused by the type check (TS2554) |
| S-check-1.10 | `ACTION_CALLED_IN_OWNED_SCOPE` | A computed calls a function that writes a signal. | builds, and misbehaves |
| S-check-1.11 | `IO_IN_FN` | A function that the view calls also logs. | builds, and is correct |
| S-check-1.12 | `REACTIVE_WRITE_IN_OWNED_SCOPE` | A function made in the component's body writes a signal. | builds, and is correct |
| S-check-1.13 | `ASYNC_STORE_SETTER` | A draft block asks its question again. | no equivalent |
| S-check-1.14 | `WRITE_TO_NON_SOURCE` | A handler writes a computed. | refused (THANE419) |
| S-check-1.15 | `GUESS_OUTSIDE_HOLD` | An effect makes an optimistic value. | refused (THANE425) |
| S-check-1.16 | `INVALID_REFRESH_TARGET` | A plain signal is asked to load again. | refused by the type check (TS2339) |
| S-check-1.17 | `INVALID_AFFECTS_TARGET` | An action reloads one of its arguments, which is a number. | refused by the type check (TS2339) |
| S-check-2.1 | `EFFECT_WRITES_OWN_SOURCE` | An effect clamps the signal it reads. | builds, and is correct |
| S-check-2.2 | `EFFECT_WRITES_OWN_SOURCE` | An effect writes a signal that a computed it reads is worked out from. | builds, and is correct |
| S-check-2.3 | `EFFECT_WRITES_OWN_SOURCE` | An effect adds one to the signal it reads. | builds, and is correct |
| S-infer-1.1 | `UNCAUGHT_ACTION_FAILURE` | An action awaits a save that can fail, and nothing shows that it failed. | refused (THANE421) |
| S-infer-1.2 | `GUESS_OUTSIDE_HOLD` | An effect makes an optimistic value. | refused (THANE425) |
| S-infer-2.1 | `HELD_WRITE` | A handler writes a signal, awaits a save, and writes the signal again. | refused (THANE423) |
| S-infer-2.2 | `HELD_WRITE` | The same, with the first write in a function that the handler calls. | refused (THANE423) |
| S-infer-5.1 | `STALE_OWN_READ` | A handler reads a signal that it has just written. | builds, and is correct |
| S-infer-5.2 | `STALE_OWN_READ` | An action compares, after its `await`, a signal that it wrote before it. | builds, and is correct |
| S-infer-5.3 | `STALE_OWN_READ` | A handler reads a field of an object that it has just written. | builds, and is correct |
| S-infer-6.1 | `STALE_WRITE_BACK` | An action reads a signal, awaits, and writes the signal from what it read. | refused (THANE422) |
| S-infer-6.2 | `STALE_WRITE_BACK` | The same over a list, with a first write before the `await`. | refused (THANE422) |
| S-infer-6.3 | `STALE_WRITE_BACK` | The same through a field of what was read. | refused (THANE422) |
| S-infer-7.1 | `STALE_CAPTURE` | An action writes into a loaded list, after its `await`, a row it was given at the click. | refused (THANE419) |
| S-infer-7.2 | `STALE_CAPTURE` | The same, with a row read from the list before the `await`. | refused (THANE419) |
| S-infer-7.3 | `STALE_CAPTURE` | An action copies, after its `await`, a row of one loaded list into another. | refused (THANE419) |
| S-infer-8.1 | `STALE_NEXT_READ` | A handler adds one to a counter and calls an action, and is clicked again before the action has answered. | builds, and is correct |
| S-infer-8.2 | `STALE_NEXT_READ` | An action adds one to a signal and then waits, and is called again while it waits. | builds, and is correct |
| S-infer-8.3 | `STALE_NEXT_READ` | A handler writes a counter from itself beside a plain read of it, and is clicked twice. | builds, and is correct |
| S-action-1.1 | `UNCAUGHT_ACTION_FAILURE` | An action awaits a save that can fail, and nothing shows that it failed. | refused (THANE421) |
| S-action-1.2 | `UNCAUGHT_ACTION_FAILURE` | An action catches a failure and throws another, and nothing shows it. | refused (THANE421) |
| S-action-2.1 | `IO_IN_REACTIVE` | `until` is called in an equation. | no equivalent |
| S-action-2.2 | `UNTIL_PREDICATE` | `until` is given a value and no function. | no equivalent |
| S-action-2.3 | `REACTIVE_WRITE_IN_OWNED_SCOPE` | `until`'s condition writes. | no equivalent |
| S-action-2.4 | `UNCAUGHT_ACTION_FAILURE` | `until`'s condition reads a value that can fail. | no equivalent |
| S-await-1.1 | `AWAIT_IN_EXPRESSION` | An action awaits inside the expression that it writes. | builds, and is correct |
| S-await-1.2 | `UNCAUGHT_ACTION_FAILURE` | An action catches one class of error and lets the others out, and nothing shows them. | refused (THANE421) |
| S-catch-snapshot.1 | `CATCH_NOT_ON_AWAIT` | A `catch` on a read of a value. | no equivalent |
| S-destructuring.1 | `PARSE` | A rest element that is not the last of its pattern. | refused by the type check (TS2462) |
| S-destructuring.2 | `WRITE_TO_NON_SOURCE` | A handler writes a name taken out of a signal's object. | refused (THANE419) |
| S-destructuring.3 | `WRITE_TO_NON_SOURCE` | A handler writes the rest of a signal's object. | refused (THANE419) |
| S-fail-1.1 | `UNHANDLED_FAILURE` | A loaded value has a place for each of two classes of error, and none for a third. | builds, and misbehaves |
| S-fail-1.2 | `UNHANDLED_FAILURE` | A loaded value has a place for one class of error of three. | builds, and misbehaves |
| S-fail-1.3 | `CATCH_NOT_ON_AWAIT` | A `catch` on a read of a value, in the view. | no equivalent |
| S-fail-1.4 | `NOT_AN_ERROR_CLASS` | A failure is tested against a class that nothing declares. | refused by the type check (TS2304) |
| S-fail-1.5 | `ROW_NARROWER_THAN_INFERRED` | A declared type leaves out one of the errors a value can fail with. | no equivalent |
| S-fail-2.1 | `UNHANDLED_FAILURE` | An async value is shown in content given to a child, and nothing shows that it failed. | refused (THANE420) |
| S-fail-2.2 | `UNHANDLED_FAILURE` | An async value is given to a child as a prop, and nothing shows that it failed. | refused (THANE420) |
| S-fail-2.3 | `UNHANDLED_FAILURE` | A child shows one class of error of the async value it is given. | builds, and misbehaves |
| S-fail-2.4 | `UNCAUGHT_ACTION_FAILURE` | A child's handler reads a prop that an async value fills. | builds, and is correct |
| S-fail-2.5 | `UNCAUGHT_ACTION_FAILURE` | An action catches one class of error and throws the others again, and nothing shows them. | refused (THANE421) |
| S-fail-3.1 | `UNHANDLED_FAILURE` | An async value is shown, and nothing shows that it failed. | refused (THANE420) |
| S-flush-1.1 | `IO_IN_REACTIVE` | `onFlush` is called in an equation. | no equivalent |
| S-flush-1.2 | `HOOK_CALLBACK` | `onFlush` is given a value and no function. | no equivalent |
| S-settled-1.1 | `IO_IN_REACTIVE` | `onSettled` is called in an equation. | no equivalent |
| S-settled-1.2 | `SETTLED_CLEANUP_UNOWNED` | `onSettled`'s function returns a cleanup. | no equivalent |
| S-guess-equation.1 | `WRITE_TO_NON_SOURCE` | A handler writes a computed. | refused (THANE419) |
| S-guess-equation.2 | `WRITE_TO_NON_SOURCE` | A child's action puts an optimistic value over a prop. | refused by the type check (TS2339) |
| S-guess-equation.3 | `GUESS_ON_DEFERRED` | An optimistic value over a deferred equation. | no equivalent |
| S-guess-equation.4 | `GUESS_WHILE_LOADING` | An action makes an optimistic value from the value on screen, while a new value loads. | builds, and misbehaves |
| S-store-2.1 | `ST-3a` | A draft block writes another source. | no equivalent |
| S-store-3.1 | `UNSTABLE_LIST_IDENTITY` | A list of records that are made anew on each change, with no key. | builds, and is correct |
| S-store-4.1 | `INVALID_REFRESH_TARGET` | A plain signal is asked to load again. | refused by the type check (TS2339) |
| S-surface-1.1 | `IO-2` | A computed logs. | builds, and is correct |
| S-surface-1.2 | `W-2` | A computed writes a signal. | refused (THANE418) |
| S-surface-1.3 | `SNAPSHOT_INITIALIZER` | A signal starts from a read of another signal. | builds, and misbehaves |
| S-region-1.1 | `W-1` | A handler writes a computed. | refused (THANE419) |
| S-region-6.1 | `SNAPSHOT_ARGUMENT` | A function that sets up an effect is given one read of a signal, and its result is shown. | refused (THANE417) |
| S-region-6.2 | `E-9` | A function that makes a signal is called in the view. | builds, and is correct |

## What Misbehaves

Each of these has a test in `e2e/tests/scenarios.spec.ts` that asserts what would be right and is marked as an
expected failure.

- **A `failed` template that tests the class of the error** (S-fail-1.1, S-fail-1.2, S-fail-2.3). ReactiveScript's
  types say what a value can fail with, and its checker asks for a place for each class. In Thane `error()` is
  an `Error` of any class, and the build asks only that a failure is shown somewhere
  ([THANE420](../lint-rules.md#thane420)). A `failed` template made of
  `` when(user.error() instanceof NotFound, html`…`) `` passes, and a failure of another class, such as the
  request itself, shows nothing. What to write: a `failed` template that shows something for any error, with the
  classes it knows inside it.
- **An optimistic value worked out from the value on screen** (S-guess-equation.4).
  `likes.optimistic((likes() ?? 0) + 1)`, made while `likes` loads the answer to a new question, is the old answer
  plus one. It stays over the new answer until the save has finished and `likes` has loaded again. What to write:
  the function form, `likes.optimistic((n) => (n ?? 0) + 1)`, which is applied over each value that loads
  ([AC-3](../reactivity-rules.md#ac-3)).
- **A signal that starts from a read of another signal** (S-surface-1.3). `const email = signal(form().email)`
  reads `form` once. [THANE417](../lint-rules.md#thane417) reports a setup variable that is read once and shown,
  and does not report a signal's first value. What to write: `linked(() => form().email)`
  ([SG-4](../reactivity-rules.md#sg-4)), or `untrack()` around the read when once is meant.
- **A computed that calls a function which writes** (S-check-1.10). [THANE418](../lint-rules.md#thane418) refuses
  a write that is written in the computed's own function. One that a called function makes throws in a development
  build, with a message that names the computed, and happens in a production build
  ([A Computed Writes No Signal](../signals.md#a-computed-writes-no-signal)).
- **Two computeds that read each other** (S-core-1.3, S-check-1.2). Written without types, both fail the type
  check, which cannot work out either type (TS7022). With the types written they build, and mounting throws
  `ReferenceError: Cannot access 'b' before initialization`, because a computed works out its value when it is
  made. The failure is at once and in every build, and its message is JavaScript's: it does not say that two
  computeds read each other. S-check-1.2 reads the second computed in a branch that only the first run takes, so
  it runs when the second is declared first; ReactiveScript refuses it in either order.

## What Has No Equivalent

| What ReactiveScript has                                          | Programs                                    |
| ---------------------------------------------------------------- | ------------------------------------------- |
| `until`, an action waiting for a condition over signals          | S-action-2.1 to 4                           |
| `pre`, the value an equation had before its last change          | S-check-1.3, S-check-1.4                    |
| Draft blocks, which write one path of a store                    | S-check-1.13, S-store-2.1                   |
| `onFlush`, a write kept out of another change's hold             | S-flush-1.1, S-flush-1.2                    |
| `onSettled`, a function run when a change has been shown         | S-settled-1.1, S-settled-1.2                |
| `value catch …`, a `catch` on a read                             | S-catch-snapshot.1, S-fail-1.3              |
| Types that say what a value can fail with                        | S-fail-1.5                                  |
| Deferred equations                                               | S-guess-equation.3                          |

The first five come from Solid 2.0 holding a change until what it started has answered. Thane shows a write when
it is made, so there is nothing to wait for and nothing to keep a write out of. A read of an async computed in
Thane does not throw: it gives the value or `undefined`, and the failure is in `error()`.

## Running It

```bash
bun test src/compiler/testing/reactivescript-scenarios.test.ts
bun run e2e:test --project "scenarios-*"
```

The first builds every port and compares what the build prints with its fixture in
`src/compiler/testing/reactivescript-scenarios/`, one file for each scenario. It also checks this page's table and
counts against the fixtures. The second runs the ports that build, which are the files of
`e2e/scenarios-app/ports/`.
