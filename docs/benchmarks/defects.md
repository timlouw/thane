# The Defect Benchmark: a Pilot

How many reactive-state defects does a coding agent ship when it builds the same feature in React 19, Solid 2.0,
[ReactiveScript](https://github.com/solidjs/reactivescript) and Thane?

A fresh agent session gets a brief, a fake backend, its framework's checker and four visible tests, and builds the
app. What it leaves is run against hidden tests, which drive the same brief under adversarial timing: answers that
arrive out of order, requests that fail, a live feed that has to be closed. A hidden test that fails is one defect,
counted under the kind of defect the test looks for.

The method is the one of ReactiveScript's own evaluation (`eval/` in its repository), with Solid 2.0 and Thane
added as arms and the defects counted by kind. The harness, the briefs, the tests, a reference app for every
brief in every framework, and every app the sessions left are in
[`bench/defects`](../../bench/defects/README.md), whose README has the method in full.

This is a pilot: three specs, four frameworks and five runs of each, which is 60 sessions. It was made twice on
2026-12-10, with a large model and with a small one. A third set, on 2026-12-15, ran ReactiveScript and Thane
alone with a model of the size between: [A Third Set](#a-third-set-reactivescript-and-thane). A fourth and a
fifth, on 2026-12-19, ran Thane alone, before and after a change the fourth pointed to:
[Two More Sets](#two-more-sets-thane-alone).

## The Result

| Model            |                     | React 19 | Solid 2.0 | ReactiveScript |    Thane |
| :--------------- | :------------------ | -------: | --------: | -------------: | -------: |
| Large model      | Runs with no defect | 15 of 15 |  14 of 15 |       14 of 15 | 15 of 15 |
|                  | Hidden tests failed | 0 of 250 |  1 of 250 |       1 of 250 | 0 of 250 |
| Small model      | Runs with no defect | 15 of 15 |  14 of 15 |        9 of 15 | 15 of 15 |
|                  | Hidden tests failed | 0 of 250 |  1 of 250 |      23 of 250 | 0 of 250 |

- **With the large model the suite is at its ceiling.** 58 of 60 runs have no defect, and the two that have one
  fail one test each, in two frameworks.
- **With the small model, React, Solid 2.0 and Thane stay there, and ReactiveScript does not.** Its five carts
  all have defects, and so has one of its five catalogues.
- **Thane and React have no failed hidden test in 30 runs each.** A model has seen a great deal of React and
  nothing of Thane: what a Thane session had instead was the 1,999 words of `AGENTS.md` and `thane check`.

The pilot does not rank React, Solid 2.0 and Thane.
[What the Numbers Say, and What They Do Not](#what-the-numbers-say-and-what-they-do-not) has why.

### By Kind of Defect

A cell is the defects of that kind in a run, as the median of the framework's runs of those specs with the least
and the most, and then the hidden tests of that kind that failed, of those that were run.

**Large model**

| Defect                             | Specs                  |            React 19 |           Solid 2.0 |      ReactiveScript |               Thane |
| :--------------------------------- | :--------------------- | ------------------: | ------------------: | ------------------: | ------------------: |
| Stale UI after a state change      | catalogue, cart, stock | 0 (0 to 0); 0 of 80 | 0 (0 to 0); 0 of 80 | 0 (0 to 0); 0 of 80 | 0 (0 to 0); 0 of 80 |
| Lost update from an async race     | catalogue, cart        | 0 (0 to 0); 0 of 40 | 0 (0 to 1); 1 of 40 | 0 (0 to 1); 1 of 40 | 0 (0 to 0); 0 of 40 |
| UI stuck after a failure           | catalogue, cart, stock | 0 (0 to 0); 0 of 75 | 0 (0 to 0); 0 of 75 | 0 (0 to 0); 0 of 75 | 0 (0 to 0); 0 of 75 |
| Leaked subscription after unmount  | stock                  | 0 (0 to 0); 0 of 35 | 0 (0 to 0); 0 of 35 | 0 (0 to 0); 0 of 35 | 0 (0 to 0); 0 of 35 |
| Optimistic value wiped by a reload | cart                   | 0 (0 to 0); 0 of 20 | 0 (0 to 0); 0 of 20 | 0 (0 to 0); 0 of 20 | 0 (0 to 0); 0 of 20 |

**Small model**

| Defect                             | Specs                  |            React 19 |           Solid 2.0 |       ReactiveScript |               Thane |
| :--------------------------------- | :--------------------- | ------------------: | ------------------: | -------------------: | ------------------: |
| Stale UI after a state change      | catalogue, cart, stock | 0 (0 to 0); 0 of 80 | 0 (0 to 0); 0 of 80 |  0 (0 to 2); 2 of 80 | 0 (0 to 0); 0 of 80 |
| Lost update from an async race     | catalogue, cart        | 0 (0 to 0); 0 of 40 | 0 (0 to 0); 0 of 40 |  0 (0 to 3); 5 of 40 | 0 (0 to 0); 0 of 40 |
| UI stuck after a failure           | catalogue, cart, stock | 0 (0 to 0); 0 of 75 | 0 (0 to 1); 1 of 75 | 0 (0 to 3); 10 of 75 | 0 (0 to 0); 0 of 75 |
| Leaked subscription after unmount  | stock                  | 0 (0 to 0); 0 of 35 | 0 (0 to 0); 0 of 35 |  0 (0 to 0); 0 of 35 | 0 (0 to 0); 0 of 35 |
| Optimistic value wiped by a reload | cart                   | 0 (0 to 0); 0 of 20 | 0 (0 to 0); 0 of 20 |  1 (0 to 3); 6 of 20 | 0 (0 to 0); 0 of 20 |

### By Spec

The defects of each of a cell's five runs, in the order the runs were made.

| Model            | Spec      | Hidden tests | React 19      | Solid 2.0     | ReactiveScript | Thane         |
| :--------------- | :-------- | -----------: | :------------ | :------------ | :------------- | :------------ |
| Large model      | catalogue |           20 | 0, 0, 0, 0, 0 | 0, 0, 0, 0, 0 | 0, 1, 0, 0, 0  | 0, 0, 0, 0, 0 |
|                  | cart      |           16 | 0, 0, 0, 0, 0 | 0, 0, 0, 1, 0 | 0, 0, 0, 0, 0  | 0, 0, 0, 0, 0 |
|                  | stock     |           14 | 0, 0, 0, 0, 0 | 0, 0, 0, 0, 0 | 0, 0, 0, 0, 0  | 0, 0, 0, 0, 0 |
| Small model      | catalogue |           20 | 0, 0, 0, 0, 0 | 0, 0, 0, 0, 0 | 0, 0, 0, 0, 5  | 0, 0, 0, 0, 0 |
|                  | cart      |           16 | 0, 0, 0, 0, 0 | 0, 0, 0, 0, 0 | 3, 3, 1, 3, 8  | 0, 0, 0, 0, 0 |
|                  | stock     |           14 | 0, 0, 0, 0, 0 | 0, 1, 0, 0, 0 | 0, 0, 0, 0, 0  | 0, 0, 0, 0, 0 |

### The Hidden Tests That Failed

The number is the runs that failed the test, of the cell's five.

| Model            | Spec      | Test                                                                                       | Framework      | Runs |
| :--------------- | :-------- | :----------------------------------------------------------------------------------------- | :------------- | ---: |
| Large model      | catalogue | race: an answer for a category left and come back to does not show the other category      | ReactiveScript |    1 |
|                  | cart      | race: an older save still in the air does not bring back its quantity                      | Solid 2.0      |    1 |
| Small model      | catalogue | stuck: retry after a list failure loads the list                                           | ReactiveScript |    1 |
|                  |           | stuck: changing the category after a list failure shows loading, then the list             | ReactiveScript |    1 |
|                  |           | stuck: selecting another product after a detail failure shows loading, not the old message | ReactiveScript |    1 |
|                  |           | stale: the detail shows nothing of the product selected before while the next loads        | ReactiveScript |    1 |
|                  |           | stale: the selected mark moves with the selection                                          | ReactiveScript |    1 |
|                  | cart      | stuck: a failed refresh leaves the lines, shows the message, and the next refresh works    | ReactiveScript |    4 |
|                  |           | wiped: the cart read after one save does not undo a later change                           | ReactiveScript |    3 |
|                  |           | race: an older save still in the air does not bring back its quantity                      | ReactiveScript |    3 |
|                  |           | stuck: a change after a failed refresh still saves                                         | ReactiveScript |    2 |
|                  |           | wiped: the cart read after another line's save does not undo this line's change            | ReactiveScript |    1 |
|                  |           | stuck: after a declined save the next change saves and clears the message                  | ReactiveScript |    1 |
|                  |           | wiped: an accepted save does not show the old quantity while the cart is read again        | ReactiveScript |    1 |
|                  |           | wiped: a refresh answer that arrives while a save is in the air does not change the line   | ReactiveScript |    1 |
|                  |           | race: two saves answering out of order leave the latest quantity                           | ReactiveScript |    1 |
|                  |           | race: saves in order, each read arriving late, end on the latest quantity                  | ReactiveScript |    1 |
|                  | stock     | stuck: retry after the products fail loads them                                            | Solid 2.0      |    1 |

Every run built, every run passed its framework's checker and the four visible tests, and no hidden test failed
once and passed when it was run again.

## What the Numbers Say, and What They Do Not

- **The suite is too easy for these models to tell React, Solid 2.0 and Thane apart.** A cell is five runs, and
  nearly every cell is five runs with no defect. One defect in 15 runs against none is no difference. A larger
  run with the same three briefs would say the same thing more often: to separate these three, the briefs have
  to be harder.
- **What holds for Thane is the zero, with its condition.** Two models built three features in a framework that
  is not in their training data, from a guide of 1,999 words and the build's diagnostics, and 500 hidden tests
  found nothing. React had the same result with no guide at all. So the pilot does not show that an agent ships
  fewer defects in Thane than in React. It shows that it did not ship more.
- **ReactiveScript's cart with the small model is the one cell that is not noise.** Five runs of five have
  defects, against none of five in each other framework, and none of ReactiveScript's five with the large model.
  It is one brief, one model and version 0.3.1 of a language that was announced as experimental. [What the
  Sessions Ran Into](#what-the-sessions-ran-into) has what failed.
- **A defect is a failed test, not a bug count.** One mistake can fail several tests: the catalogue with 5 and
  the cart with 8 are one run each. A mistake that no test looks for is not counted, so a zero is not proof of
  none.
- **The tests were written by Thane's author**, from the brief and the React reference first, with the other
  references after. Every hidden test is passed by a reference app in each framework, so each can be passed, but
  which behaviour gets a test was one person's choice.
- **Thane is the home arm.** Its version is the repository's own, its guide is the one that ships with it, and
  the pilot's first set led to two fixes in it before the second ([below](#what-the-pilot-found-in-thane)).
- **Training data differs by arm.** A model has seen a great deal of React, some Solid 1, and next to nothing of
  Solid 2.0, ReactiveScript or Thane. Each of the last three had the documentation its npm package ships
  instead: about 20,300 words for Solid 2.0, about 11,900 for ReactiveScript, and 1,999 for Thane.

## What a Session Took

Medians of a framework's 15 sessions, with the least and the most for the runs of the two commands. A session
could run `./check` (its framework's checker) and `./test` (the visible tests) 15 times in all. The cost is at
list prices.

| Model            | Framework      | Runs of `./check` and `./test` | First `./check` passed | Minutes | Output tokens |  Cost | Cost of all 15 |
| :--------------- | :------------- | -----------------------------: | ---------------------: | ------: | ------------: | ----: | -------------: |
| Large model      | React 19       |                     2 (2 to 2) |               15 of 15 |     1.2 |         7,656 | $0.39 |          $5.72 |
|                  | Solid 2.0      |                     2 (2 to 4) |               15 of 15 |     1.6 |        10,109 | $0.62 |          $9.14 |
|                  | ReactiveScript |                    4 (3 to 12) |                9 of 15 |     2.3 |        13,485 | $0.71 |         $14.92 |
|                  | Thane          |                     5 (2 to 7) |               14 of 15 |     2.6 |        14,573 | $0.78 |         $11.45 |
| Small model      | React 19       |                     2 (2 to 4) |               13 of 15 |     1.1 |        13,298 | $0.01 |          $0.24 |
|                  | Solid 2.0      |                     2 (2 to 4) |               13 of 15 |     1.4 |        14,896 | $0.02 |          $0.32 |
|                  | ReactiveScript |                    5 (2 to 10) |                6 of 15 |     1.9 |        22,618 | $0.03 |          $0.53 |
|                  | Thane          |                     3 (2 to 6) |                3 of 15 |     2.1 |        24,188 | $0.03 |          $0.46 |

- **React is the cheapest to build in, and Thane and ReactiveScript cost about twice its output tokens.** A
  React session wrote the app, ran each command once and stopped. A session in a framework the model had not
  seen read the guide first and checked more.
- **The large model wrote Thane that `thane check` passed on the first run in 14 of 15 sessions.** Its extra
  runs are runs of `./test`. In the two frameworks it had not seen, it tested what the visible tests leave out:
  13 of its 15 Thane sessions and all 15 of its ReactiveScript sessions wrote tests of their own, and none of
  its React or Solid sessions did. A bug in Thane's runtime, now fixed, cost four of the Thane sessions a run as
  well.
- **The small model wrote Thane that the first check refused in 12 of 15 sessions, and every one of the 15 ended
  with no defect.** Besides type errors, the checks reported a signal without its call
  ([THANE414](../lint-rules.md#thane414), in 4 sessions), a signal written after an `await`
  ([THANE423](../lint-rules.md#thane423), in 3), an action whose failure nothing shows
  ([THANE421](../lint-rules.md#thane421), in 3), and an async computed shown without its failure
  ([THANE420](../lint-rules.md#thane420)) and a `when()` without a template
  ([THANE014](../lint-rules.md#thane014)) in one each. Each diagnostic names what to write instead, and the
  session wrote it.

## How the Apps Were Written

What the 15 apps of a framework use, counted from their source.

| Framework      | The apps use                                   | Large model                 | Small model                                 |
| :------------- | :--------------------------------------------- | :-------------------------- | :------------------------------------------ |
| React 19       | `@tanstack/react-query`                        | 5 of 15: the stock watchers | 8 of 15: the stock watchers, 3 catalogues   |
|                | `useOptimistic`, `use()` or `Suspense`         | none                        | none                                        |
| Solid 2.0      | `action` or `createOptimistic`                 | none                        | none                                        |
|                | `<Loading>` and `<Errored>`                    | none                        | 1 of 15: the stock watcher with the defect  |
| ReactiveScript | `loading` and `errored` regions                | 13 of 15                    | 12 of 15                                    |
|                | `guess`, for the quantity a user chose         | 2 of 5 carts                | 3 of 5 carts                                |
| Thane          | `computed(async …)` for a load                 | 13 of 15: all but 2 carts   | 10 of 15: every catalogue and stock watcher |
|                | `action()` for a save                          | 5 of 5 carts                | 4 of 5 carts                                |
|                | `.optimistic()`, for the quantity a user chose | 2 of 5 carts                | none                                        |

The React and the Solid apps are written alike: state of their own, a promise's `.then()` where there is no
query library, and most often a counter that tells a late answer from the current one. Nothing in either checker
asks for more, and with these briefs it was enough. A ReactiveScript app has only the language's forms to load
and save with. A Thane app loads in `computed(async …)` or saves in `action()` because the build refuses a signal
written after an `await` anywhere else. Where a framework has a form for the value a user chose, most sessions did
not take it: they kept the choice in state of their own.

## What the Sessions Ran Into

From the sessions' reports and the apps they left.

**React 19.** Nothing. Every session of the large model ran `./check` once and `./test` once, and both passed.

**Solid 2.0.** Its documentation is the longest of the four, and the apps use little of what it teaches: 29 of
30 keep a request's state in signals of their own. The one that shows a load through `<Loading>` and `<Errored>`
has the small model's Solid defect: after a failed load, its retry keeps showing the error where the brief asks
for `loading products`. The large model's Solid defect is in a cart that took the answer to each accepted save
as the server's quantity, so an older save that was answered last put its quantity back.

**ReactiveScript.** The language was new in its syntax as well as its rules, and its sessions failed more checks
than any other framework's: 9 of 26 with the large model, 20 of 42 with the small model. The cart is where it
shows. ReactiveScript's form for a value the user chose is `guess`, and sessions of both models reported that
the guesses made on one list end together, so a save that the server declined stays on the page until the other
saves have finished. Some carts kept the choice by hand instead, with a list of the saves in the air. The large
model's five carts pass every hidden test, either way. The small model's five each fail between 1 and 8 of 16:

- In four, the message of a failed refresh is still on the page while the next refresh is out, where the brief
  clears it when that refresh starts. A question that is asked again keeps its failure until the new answer, and
  a write that an action makes is held until the action has finished, unless it is made in `onFlush`: the
  checker accepts both, and the page is late.
- In three, a line goes back to an older quantity: when an older save is answered after a later one, and when
  the cart read of one save arrives while a later change is still being saved.

**Thane.** Three things, none of which became a defect:

- An attribute binding cannot take its attribute away. The catalogue's selected row has `aria-current="true"`.
  Nine of the ten Thane catalogues gave the other rows `aria-current="false"`, and most of their sessions said
  why: they could not find that a binding removes an attribute. The tenth wrote `null` for the other rows,
  assuming that it would, and Thane writes `null` as the word.
- An action has to show its failure (THANE421). Two of the small model's carts showed failures through a status
  line of their own, and added an empty hidden element that reads `error()` to satisfy the rule.
- One of the small model's carts wrote its signals after an `await` through a function it called, which THANE423
  does not follow. The app is correct: it is written as the React carts are.

## What the Pilot Found in Thane

Two bugs in the runtime, found by the large model's sessions and fixed before the small model's set was run:

- **A `computed` that changed while nothing followed it did not tell its first follower of a change back.**
  `const busy = computed(() => saving() > 0)`, first shown while a save was out, stayed on "busy" when the save
  ended. One session wrote that computed, and its own test caught the page.
- **A failure that the page shows once loading has ended was also thrown as an uncaught error.** A page written
  as `` when(list.loading(), html`…`, html`… ${String(list.error())} …`) `` showed its failure and threw it. Four
  of the five catalogue sessions wrote the page that way, saw the visible test of a failed list fail on the
  uncaught error, and wrote the page to look for the failure first.

Both are in the [changelog](../../CHANGELOG.md). The large model's set is scored against the Thane its sessions
were given (commit `d03a1cf`), and the small model's ran on Thane with both fixes (commit `ce14b36`).

What is open:

- **An attribute binding never removed its attribute.** `null`, `undefined` and `false` were written as those
  words, and nine of the ten catalogues gave every unselected row `aria-current="false"` for want of a way to have
  none. Since then a binding that gives `null` or `undefined` leaves its attribute out
  ([Attribute Bindings](../templates.md#attribute-bindings)).
- **`optimistic()` is not what most sessions reached for.** The brief's rule is that a line keeps the user's
  choice until a cart read that was asked after its save has arrived, with several saves of one line in the air.
  Thane's reference cart does it with `optimistic()` and a count of the changes to each line; two of the ten
  Thane carts use `optimistic()`, and the other eight keep the choice in signals of their own. Since then a
  value for one line is given with the line's key, `cart.optimistic(next, { key: id })`, the reference cart is
  written with it, and so are all ten carts of the [fourth and fifth sets](#two-more-sets-thane-alone).
- **Two rules can be met without what they ask for.** THANE421 was satisfied by an element that reads `error()`
  and shows nothing, and THANE423 did not see a signal that is written after an `await` by a function the code
  calls. Since then an action that catches its own failures needs no read of `error()`, and THANE423 follows a
  function of the same file, one call deep.

## A Third Set: ReactiveScript and Thane

ReactiveScript and Thane are the two of the four whose builds refuse reactive mistakes, and only the pilot's
small model told them apart. On 2026-12-15 the two were run again, with a model of the size between the pilot's
two: 30 sessions, five of each spec in each framework, with the pilot's briefs, prompt, tests and limits.

|                                                        | ReactiveScript |      Thane |
| :----------------------------------------------------- | -------------: | ---------: |
| Runs with no defect                                    |       10 of 15 |   12 of 15 |
| Hidden tests failed                                    |      13 of 250 |   8 of 250 |
| Sessions whose first `./check` passed                  |        2 of 15 |    8 of 15 |
| Runs of `./check` that failed                          |       23 of 48 |    8 of 27 |
| Runs of `./check` and `./test`: median (least to most) |    4 (2 to 14) | 3 (2 to 6) |
| Minutes: median                                        |            0.7 |        0.5 |
| Output tokens: median                                  |          4,743 |      3,408 |
| Cost: median                                           |          $0.19 |      $0.15 |
| All 15 sessions: minutes                               |           20.6 |       11.6 |
| All 15 sessions: output tokens                         |        107,140 |     61,521 |
| All 15 sessions: cost                                  |          $3.47 |      $2.20 |

The hidden tests of each kind that failed, of those that were run:

| Defect                             | Specs                  | ReactiveScript |   Thane |
| :--------------------------------- | :--------------------- | -------------: | ------: |
| Stale UI after a state change      | catalogue, cart, stock |        0 of 80 | 2 of 80 |
| Lost update from an async race     | catalogue, cart        |        2 of 40 | 2 of 40 |
| UI stuck after a failure           | catalogue, cart, stock |       11 of 75 | 2 of 75 |
| Leaked subscription after unmount  | stock                  |        0 of 35 | 0 of 35 |
| Optimistic value wiped by a reload | cart                   |        0 of 20 | 2 of 20 |

The defects of each of a cell's five runs, in the order the runs were made:

| Spec      | Hidden tests | ReactiveScript | Thane         |
| :-------- | -----------: | :------------- | :------------ |
| catalogue |           20 | 0, 5, 0, 0, 5  | 2, 2, 0, 0, 0 |
| cart      |           16 | 0, 1, 0, 1, 0  | 0, 4, 0, 0, 0 |
| stock     |           14 | 0, 1, 0, 0, 0  | 0, 0, 0, 0, 0 |

- **A Thane session took less of everything.** The 15 took 56% of the time of ReactiveScript's 15, 57% of the
  output tokens and 63% of the cost, and ran the two commands 45 times against 80. Its first check passed in 8
  sessions of 15, against 2 of 15.
- **The defects do not tell the two apart.** Twelve runs against ten is two runs, in cells of five, and one
  mistake fails several tests: ReactiveScript's 13 failed tests are five runs, and Thane's 8 are three. What the
  set shows is that the sessions shipped no more defects in Thane, and reached that sooner.
- **ReactiveScript's defects are one mistake, made three times, and one race.** Two catalogues and a stock
  watcher wrote the failure region around the loading region
  (`errored fallback(e) { … } { loading on(key) fallback { … } { … } }`), and once the failure is on the page a
  retry, or another choice, leaves it there: 11 failed tests. The seven catalogues and stock watchers that wrote
  the loading region around the failure region pass every test. The checker accepts both. Two carts let an older
  save that is answered last put its quantity back, the test that carts failed in the pilot as well.
- **Thane's defects are a bug of Thane's and two mistakes no rule looks for.** One catalogue fails two tests on a
  bug in the runtime ([below](#what-the-set-found-in-thane)). Another asked whether the detail was still loading
  before it asked whether it had failed, with a test that is also true after a failure, and showed a failed
  detail as loading. One cart kept the user's choice in signals of its own, in an effect that reads the signals
  it writes, and a cart read dropped a choice while a later save was out: 4 tests.
- **What the first checks refused.** Of ReactiveScript's 23 failed checks, 7 are syntax the parser does not take,
  in five sessions, and all five stock watchers declared a local with `let` in a component (`JS_LOCAL`); a read
  outside the loading region that waits on it (`LOADING_ON_OUTSIDE_HOLD`) and a failure nothing handles
  (`UNHANDLED_FAILURE`) were reported in three sessions each. Of Thane's 8, five sessions had type errors, four
  of them a property that does not exist; two wrote a `when()` branch as a function without its parameter
  ([THANE014](../lint-rules.md#thane014)), and one an action whose failure nothing shows
  ([THANE421](../lint-rules.md#thane421)).
- **How the apps were written.** Every ReactiveScript catalogue and stock watcher has `loading` and `errored`
  regions and no cart has, and two of the five carts use `guess`. Every Thane catalogue and stock watcher loads
  in `computed(async …)`, and one cart; two of the five carts save in `action()`, and none uses `.optimistic()`.
  Two ReactiveScript sessions wrote tests of their own, and one of them ended with one of those failing; no Thane
  session wrote any.

### What the Set Found in Thane

Two bugs, both fixed since. The set is scored against the Thane its sessions were given (commit `0b46519`).

- **A list from a function of the component was drawn once.** `repeat(rows(), …)`, where
  `const rows = () => all().filter(…)`, never drew its rows again, with no error from the build or in the browser.
  One catalogue session wrote it, saw three of the four visible tests fail twice, made the function a
  `computed`, and left an app with no defect.
- **A `when()` branch read its value after the value had gone.** A branch that shows what an async computed has
  loaded ran once more when the computed was asked again, before the branch was taken away, and threw. It is the
  catalogue with the two `stale` defects: on Thane with the fix, the app as the session left it passes all 20
  hidden tests.

Both are in the [changelog](../../CHANGELOG.md), each with a test of the page that showed it.

### How the Set Was Run

As the pilot ([below](#how-it-was-run)), with these differences:

- **Two frameworks, and one model of the size between.** React and Solid 2.0 were not run.
- **Both checkers and the visible tests ran in Linux.** The machine's application control had begun to block the
  native compilers of ReactiveScript and Solid on Windows, so `./check` and `./test` of both frameworks were
  passed through to the same toolchains in WSL, and the set was scored there. The pilot ran on Windows.
- **The audit.** Four sessions are named by it and all count. Three lost about two minutes each to a shell command
  of their own that waited for input, which the client moved to the background: two read the output it had
  saved, and all three stopped the command with the client's own tools, which are no file, search or shell tool.
  The fourth is named for an expression in a `sed` command that reads as a drive. No session read anything
  outside its run directory that bears on the task.
- **Rounds.** Five rounds of one run for each of the six cells.
- **Cost.** $5.67 at list prices.

## Two More Sets: Thane Alone

After the third set Thane changed in the places its sessions had tripped over: a failure is an `Error` with a
message to show, an optimistic value takes a key, a binding that gives `undefined` leaves its attribute out, and a
`when()` can be a branch of a `when()`. On 2026-12-19 the Thane sessions were run again, twice: 15 sessions on that
Thane (the fourth set), and 15 after the one change the fourth set pointed to (the fifth). The model, the briefs,
the prompt, the tests and the limits are the third set's.

|                                                        | Third set  | Fourth set | Fifth set  |
| :----------------------------------------------------- | ---------: | ---------: | ---------: |
| Runs with no defect                                    |   12 of 15 |   13 of 15 |   15 of 15 |
| Hidden tests failed                                    |   8 of 250 |   4 of 250 |   0 of 250 |
| Sessions whose first `./check` passed                  |    8 of 15 |    7 of 15 |   11 of 15 |
| Runs of `./check` that failed                          |    8 of 27 |   10 of 27 |    5 of 21 |
| Runs of `./check` and `./test`: median (least to most) | 3 (2 to 6) | 3 (2 to 4) | 2 (2 to 4) |
| All 15 sessions: runs of the two commands              |         45 |         42 |         37 |
| All 15 sessions: minutes                               |       11.6 |        7.1 |        7.3 |
| All 15 sessions: output tokens                         |     61,521 |     45,407 |     42,839 |
| All 15 sessions: cost                                  |      $2.20 |      $2.04 |      $2.45 |

The hidden tests of each kind that failed, of those that were run:

| Defect                             | Specs                  | Third set | Fourth set | Fifth set |
| :--------------------------------- | :--------------------- | --------: | ---------: | --------: |
| Stale UI after a state change      | catalogue, cart, stock |   2 of 80 |    0 of 80 |   0 of 80 |
| Lost update from an async race     | catalogue, cart        |   2 of 40 |    0 of 40 |   0 of 40 |
| UI stuck after a failure           | catalogue, cart, stock |   2 of 75 |    4 of 75 |   0 of 75 |
| Leaked subscription after unmount  | stock                  |   0 of 35 |    0 of 35 |   0 of 35 |
| Optimistic value wiped by a reload | cart                   |   2 of 20 |    0 of 20 |   0 of 20 |

- **What the fourth set found: one parameter with two meanings.** The function a `when()` takes received the
  condition's value in one form, `` when(user(), (u) => html`${u.name}`) ``, and the async computed in the other,
  `` when(user, (u) => html`${u().name}`, { failed }) ``. Five of the eight first checks that failed are that
  parameter read the other way: three catalogues took the computed for its value (`repeat(items, …)`, `p.title`),
  and a catalogue and a stock watcher called the value. Two carts wrote the function without a parameter,
  `` when(cart, () => html`…`) ``, and a catalogue's second check was refused for a function whose body was a
  `when()`.
- **And one page that the state form cannot be.** The set's four failed tests are two carts that showed the cart
  with `when(cart, ready, { loading, failed })`. A refresh that fails must leave the lines there, and `failed`
  takes the place of `ready`.
- **What changed between the two.** The function receives the value in both forms, and its body can be a
  `when()`. The guide names the function without a parameter beside its error, and says how to keep what loaded
  when a reload fails: a condition on the value, `when(cart(), ready, when(cart.error(), failed, loading))`. Both are in the [changelog](../../CHANGELOG.md).
- **The fifth set.** None of its four failed first checks is about `when()`: three read a loaded value that may
  be `null` or `undefined` without a test for it, and one is an import nothing uses. All five carts keep their
  lines through a refresh that fails, each with a condition on the cart's value. All ten carts of the two sets
  give their optimistic value a key, where no cart of the third set used `optimistic()` at all.
- **What the two sets do not show.** Fifteen sessions of one model on three briefs: eleven first checks against
  seven could be chance, and so could fifteen clean runs against thirteen. What they do show is where the failed
  checks came from, and that those are gone. The cost is that of reading the guide and the brief, which a
  session does once: it does not follow the output tokens.

The sets were run as the third ([above](#how-the-set-was-run)), with Thane alone. Each is scored against the Thane
its sessions were given: commits `4a3d850` and `c7d141f`. In both, the audit names no session.

## How It Was Run

- **The sessions.** Each run was a fresh session of a coding agent's command-line client, started as a subagent
  with the run's prompt and nothing else from the harness. The client adds its own instructions to a session,
  and with them the session had the repository as its starting directory and the titles of the project's notes.
  The prompt is the same text for all four frameworks but for the sentences that name the language, the entry
  file and the checker.
- **Isolation is by instruction.** The prompt tells a session to stay in its run directory, and nothing stops it
  from reading the hidden tests on the same machine. Every tool call of every session was audited: a path
  outside the run directory, a path that climbs out of it, a tool that is not a file, search or shell tool. The
  client's own permission check refused two calls, each of which would have put a copy of the visible tests in
  the folder above the run directory. Neither wrote anything.
- **One run is void.** The first session of the large model's fourth ReactiveScript cart read the first lines of
  a file of the harness, which the run directory's commands name. It was made again under the same name, as the
  rules say, and the first is kept in the results as void.
- **What counts as a run** was fixed before the first session, and so was the harness: the commits after it
  change what is recorded about a session and how the report is printed, and no test, brief or score.
- **A second model was on offer and was not asked.** The client offered each session a tool that asks another
  model, the large one, for advice. No session of either set called it.
- **Own tests.** 28 of the large model's sessions and 6 of the small model's wrote tests of their own, all of
  them in ReactiveScript or Thane: they put them in the visible tests' file for a run of `./test`, and put the
  file back. One of the small model's Thane sessions made a copy of its project inside its run directory instead
  and ran `./test` twice there, so its count of runs is 3 where it made 5.
- **Rounds.** A set ran in five rounds of one run for each of the twelve cells, so the frameworks met the same
  hours and the same load.
- **Versions.** React 19.3.1 with @tanstack/react-query 5.108.7, Solid 2.0.5, ReactiveScript 0.3.1, and Thane
  as above. Scoring is on a production build in the Chromium that Playwright bundles.
- **One score was taken again.** In the pass that scored the small model's set, a visible test of one run failed
  before its page loaded, on a network error of the machine (`net::ERR_NO_BUFFER_SPACE`). `score.ts` was run on
  that run again, and the test passed.
- **Cost.** $41.22 for the large model's 60 sessions and $1.79 for the void one, and $1.55 for the small model's
  60, at list prices.

## Running It

```bash
bun bench/defects/harness/setup.ts       # each framework's packages, once
bun bench/defects/harness/validate.ts    # every reference app passes every test; every naive draft fails hidden ones
bun bench/defects/harness/report.ts bench/defects/results/large-2026-12-10/results.json
bun bench/defects/harness/report.ts bench/defects/results/small-2026-12-10/results.json
bun bench/defects/harness/report.ts bench/defects/results/mid-2026-12-15/results.json
```

The last two print the tables of this page from the scores. `bench/defects/results/` has both sets: each run as
its session left it, with its run log, its reply and what the session cost.
[The README](../../bench/defects/README.md) has the commands that make a run and score it.

← [Back to Docs](../README.md)
