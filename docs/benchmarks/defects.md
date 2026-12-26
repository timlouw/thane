# The Defect Benchmark

How many reactive-state defects does a coding agent ship when it builds the same feature in React 19, Solid 2.0,
Angular 22, [ReactiveScript](https://github.com/solidjs/reactivescript) and Thane?

A fresh agent session gets a brief, a fake backend, its framework's checker and four visible tests, and builds the
app. What it leaves is run against hidden tests, which drive the same brief under adversarial timing: answers that
arrive out of order, requests that fail, a live feed that has to be closed. A hidden test that fails is one defect,
counted under the kind of defect the test looks for.

The method is the one of ReactiveScript's own evaluation (`eval/` in its repository), with Solid 2.0, Angular 22 and
Thane added as arms and the defects counted by kind. The harness, the briefs, the tests, a reference app for every
brief in every framework, and every app the sessions left are in
[`bench/defects`](../../bench/defects/README.md), whose README has the method in full.

Thirteen sets of sessions were run. Each is on this page, in order, with what it found in Thane:

| Set                                                                                     | Day        | Model                  |  Sessions | Runs with no defect                                                |
| :-------------------------------------------------------------------------------------- | :--------- | :--------------------- | --------: | :----------------------------------------------------------------- |
| [First](#the-first-two-sets-the-pilot), three specs                                     | 2026-12-10 | Large                  |        60 | Of 15: React 15, Solid 14, ReactiveScript 14, Thane 15             |
| [Second](#the-first-two-sets-the-pilot), the same                                       | 2026-12-10 | Small                  |        60 | Of 15: React 15, Solid 14, ReactiveScript 9, Thane 15              |
| [Third](#a-third-set-reactivescript-and-thane), the same                                | 2026-12-15 | Of the size between    |        30 | Of 15: ReactiveScript 10, Thane 12                                 |
| [Fourth, fifth](#two-more-sets-thane-alone), the same                                   | 2026-12-19 | Of the size between    | 15 and 15 | Of 15: Thane 13, then 15                                           |
| [Sixth](#a-sixth-set-five-frameworks-seven-specs), seven specs                          | 2026-12-19 | Of the size between    |       105 | Of 21: React 18, Solid 18, ReactiveScript 10, Thane 17, Angular 19 |
| [Seventh](#a-seventh-set-thane-alone-after-the-sixth), the same                         | 2026-12-19 | Of the size between    |        21 | Of 21: Thane 16                                                    |
| [Eighth, ninth](#an-eighth-and-a-ninth-set-thane-alone-around-one-rules-text), the same | 2026-12-20 | Of the size between    | 21 and 21 | Of 21: Thane 13, then 18                                           |
| [Tenth](#a-tenth-set-five-frameworks-and-a-newer-model), the same                       | 2026-12-24 | A newer version of it  |       105 | Of 21: React 21, Solid 21, ReactiveScript 17, Thane 21, Angular 21 |
| [Eleventh](#the-eleventh-more-words-about-overlapping-loads-and-saves), the same        | 2026-12-24 | The same newer version |        21 | Of 21: Thane 21                                                    |
| [Twelfth](#the-twelfth-five-frameworks-and-a-small-model), the four harder specs        | 2026-12-24 | Small                  |        60 | Of 12: React 11, Solid 12, ReactiveScript 2, Thane 10, Angular 11  |
| [Thirteenth](#a-thirteenth-set-thane-alone-with-the-longer-guide), all seven specs      | 2026-12-25 | As the tenth           |         7 | Of 7: Thane 6                                                      |

A set compares its frameworks with each other. Two sets compare only when their model is the same version.

## The First Two Sets: the Pilot

Three specs, four frameworks and five runs of each, with a large model and with a small one.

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
were given (commit `54de43b`), and the small model's ran on Thane with both fixes (commit `471c7cc`).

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

Two bugs, both fixed since. The set is scored against the Thane its sessions were given (commit `d0ae32f`).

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
its sessions were given: commits `8787436` and `becd5cf`. In both, the audit names no session.

## A Sixth Set: Five Frameworks, Seven Specs

The first five sets had three specs, and with any but the small model they were at their ceiling. On 2026-12-19
the suite was made larger and run whole: four more specs, each with more state than the first three together (a
paged list that keeps what it read, a support desk whose state several views share, a form with validation and a
save, a task list with undo), and Angular 22 as a fifth framework. 105 sessions, three of each spec in each
framework, with the model of the size between, the third set's prompt and limits, and 450 hidden tests for each
framework.

|                                                        |   React 19 |  Solid 2.0 | ReactiveScript |      Thane | Angular 22 |
| :----------------------------------------------------- | ---------: | ---------: | -------------: | ---------: | ---------: |
| Runs with no defect                                    |   18 of 21 |   18 of 21 |       10 of 21 |   17 of 21 |   19 of 21 |
| Hidden tests failed                                    |   6 of 450 |   5 of 450 |      29 of 450 |  18 of 450 |   4 of 450 |
| Hidden tests failed, without the undo spec             |   0 of 372 |   0 of 372 |      21 of 372 |   1 of 372 |   0 of 372 |
| Sessions whose first `./check` passed                  |   19 of 21 |   20 of 21 |        4 of 21 |   12 of 21 |   21 of 21 |
| Runs of `./check` that failed                          |    2 of 23 |    1 of 27 |       32 of 64 |   16 of 38 |    0 of 24 |
| Runs of `./test` that failed                           |    0 of 21 |    4 of 25 |       28 of 53 |    0 of 21 |    3 of 24 |
| Runs of `./check` and `./test`: median (least to most) | 2 (2 to 3) | 2 (2 to 6) |    6 (2 to 11) | 2 (2 to 5) | 2 (2 to 6) |
| All 21 sessions: minutes                               |       16.6 |       17.2 |           41.0 |       21.9 |       15.9 |
| All 21 sessions: output tokens                         |    123,375 |    121,548 |        250,668 |    138,270 |    114,030 |
| All 21 sessions: cost                                  |      $3.06 |      $3.74 |          $6.21 |      $3.84 |      $3.01 |

The failed hidden tests of each run, by spec:

| Spec      | Hidden tests | React 19 | Solid 2.0 | ReactiveScript |   Thane | Angular 22 |
| :-------- | -----------: | -------: | --------: | -------------: | ------: | ---------: |
| catalogue |           20 |  0, 0, 0 |   0, 0, 0 |        0, 0, 0 | 0, 0, 0 |    0, 0, 0 |
| cart      |           16 |  0, 0, 0 |   0, 0, 0 |        1, 0, 0 | 0, 0, 1 |    0, 0, 0 |
| stock     |           14 |  0, 0, 0 |   0, 0, 0 |        0, 1, 0 | 0, 0, 0 |    0, 0, 0 |
| pages     |           23 |  0, 0, 0 |   0, 0, 0 |        0, 0, 2 | 0, 0, 0 |    0, 0, 0 |
| desk      |           26 |  0, 0, 0 |   0, 0, 0 |        0, 1, 1 | 0, 0, 0 |    0, 0, 0 |
| form      |           25 |  0, 0, 0 |   0, 0, 0 |        7, 7, 1 | 0, 0, 0 |    0, 0, 0 |
| undo      |           26 |  2, 2, 2 |   1, 2, 2 |        4, 2, 2 | 7, 8, 2 |    0, 2, 2 |

And by kind of defect, of the tests of that kind that were run:

| Defect                             | React 19 | Solid 2.0 | ReactiveScript |    Thane | Angular 22 |
| :--------------------------------- | -------: | --------: | -------------: | -------: | ---------: |
| Stale UI after a state change      | 0 of 120 |  0 of 120 |       1 of 120 | 0 of 120 |   0 of 120 |
| Lost update from an async race     |  6 of 93 |   5 of 93 |       16 of 93 |  9 of 93 |    4 of 93 |
| UI stuck after a failure           | 0 of 123 |  0 of 123 |       8 of 123 | 8 of 123 |   0 of 123 |
| Leaked subscription after unmount  |  0 of 33 |   0 of 33 |        0 of 33 |  0 of 33 |    0 of 33 |
| Optimistic value wiped by a reload |  0 of 81 |   0 of 81 |        4 of 81 |  1 of 81 |    0 of 81 |

- **Six of the seven specs are still at the ceiling for React, Solid 2.0 and Angular**, with no failed test in
  372 each, and Thane has one, a cart that let an older save bring back its quantity. The four larger specs did
  not move these four apart: a task list with undo did.
- **Two tests of the undo spec fail in every framework.** A second change to a task while the first is still being
  saved: the brief asks that the task shows its latest choice whatever order the answers arrive in. 14 of the 15
  runs bring back an older toggle's mark, and 13 an older rename's title. These two tests are every test that
  React, Solid 2.0 and Angular failed, all 15, and they are what the model at this size does not write in any
  of the five. A reference app in each framework passes both.
- **Ten of Thane's 18 failed tests are one sentence.** The brief gives the message for a declined toggle,
  `could not mark "Buy milk" done: declined`. Two of the three Thane sessions on undo built their five messages
  from one template and wrote `could not mark done "Buy milk": declined`, which five hidden tests read. No
  session of another framework did. It is a slip in the wording, which the visible tests do not ask about, and
  it counts as it was scored: but it is why Thane's 8 of 123 for a stuck UI is not eight UIs that were stuck.
  Of the other eight, six are the two tests above.
- **ReactiveScript's sessions have the most defects and the most work.** Its checker refused the first check of
  17 of 21 sessions and half of all its checks, a session took a median of six runs of the two commands where
  the others took two, and the set cost twice what React's did. Two of its three forms failed seven tests each,
  in a spec that no other framework failed a test of.
- **Thane's checker cost a session one more run, and none of its tests.** 12 of 21 first checks passed, against
  19 to 21 for the three frameworks the model knows. The 16 checks that failed name a write after an `await`
  outside an action (THANE423, in six), an action whose failure nothing shows (THANE421, in six), an unused
  name (in six) and a `when()` branch that is no template (THANE014, in three). No Thane session had a run of
  `./test` fail: once its check passed, its visible tests did.
- **What the set does not show.** Three runs of each cell. React, Solid 2.0, Angular and Thane differ in one
  spec, and there by one slip made twice. The set does say that the four are level on six specs, that
  ReactiveScript is not, and what a framework's checker costs a session that has never seen the framework.

### What the Sixth Set Found in Thane

Four things, all fixed since. The set is scored against the Thane its sessions were given (commit `658c0fb`).

- **THANE421 asked for an element that could show nothing.** An action that catches its own failures and then
  waits for another action (`await reload()`) was reported as one whose `error()` nothing reads. Two sessions,
  a cart and a desk, passed the check by adding a hidden element that showed an error that cannot happen. A call
  of an action never rejects, and the rule now knows it.
- **A handler beside a two-way binding was dropped.** `<input bind:value=${name} @input=${check} />` kept the
  binding and dropped `check`, with a line in the build's log. Two form sessions saw their handler never run
  and wrote the binding out as `value=` and a handler. Both now run, the binding first.
- **An attribute written twice was reduced to the first**, with a line in the build's log only. It is a build
  error now (THANE009).
- **A two-way binding in a list row threw on every event**, and never wrote its signal. No session wrote one:
  it was found while the handler beside a binding was being fixed.

Two more are about the guide and not the compiler. All three undo sessions were unsure whether a checkbox bound
with `checked=${…}` goes back when its change is declined (it does: the binding sets the property), and wrote
around it. And no session used `optimistic()`, where all ten carts of the fourth and fifth sets had: the guide's
sentence about an action had since gained "it may write signals after an await", and the three carts of this set
kept their own record of what was being saved, in two to three times the reference app's lines. One of the
three is the cart with the defect.

### How the Sixth Set Was Run

As the third set ([above](#how-the-set-was-run)), with these differences:

- **Five frameworks and seven specs.** Angular 22.3, zoneless and with signals, is the fifth: its run directory is
  the project `ng new` makes, its checker is `ngc` with strict templates and ESLint with angular-eslint's
  recommended rules, and its guide is the `AGENTS.md` that `ng new` writes. The four new specs were written for
  this set, each with a reference app in all five frameworks that passes every test, and a naive draft that
  fails hidden tests of every kind the spec has.
- **Every checker and every visible test ran in Linux**, and the set was scored there.
- **Rounds.** Seven rounds of 15 sessions, each with the five frameworks in equal number.
- **The audit.** Three sessions are named and all count: two stopped a shell command of their own with the
  client's own tool, and the third is named for an expression in a `sed` command that reads as a drive. Five
  Solid sessions read their own output where the client had saved it. Three ReactiveScript sessions wrote tests
  of their own into the visible tests' file for a run, and put the file back.
- **Nothing was scored twice.** No hidden test failed once and passed when it was run again.
- **Cost.** $19.86 at list prices.

## A Seventh Set: Thane Alone, After the Sixth

After the sixth set Thane changed where its sessions had tripped: the four fixes above, a guide that keeps loaded
data in its async computed and shows a cart's `optimistic()` with a key, and build errors for what JSX writes
and HTML reads another way. The same day the 21 Thane sessions were run again, with the sixth set's model, briefs,
prompt, tests and limits.

|                                                        |  Sixth set | Seventh set |
| :----------------------------------------------------- | ---------: | ----------: |
| Runs with no defect                                    |   17 of 21 |    16 of 21 |
| Hidden tests failed                                    |  18 of 450 |   12 of 450 |
| Hidden tests failed, without the undo spec             |   1 of 372 |    6 of 372 |
| Sessions whose first `./check` passed                  |   12 of 21 |     6 of 21 |
| Runs of `./check` that failed                          |   16 of 38 |    26 of 53 |
| Runs of `./test` that failed                           |    0 of 21 |     3 of 28 |
| Runs of `./check` and `./test`: median (least to most) | 2 (2 to 5) |  3 (2 to 7) |
| All 21 sessions: minutes                               |       21.9 |        24.8 |
| All 21 sessions: output tokens                         |    138,270 |     158,147 |
| All 21 sessions: cost                                  |      $3.84 |       $4.46 |

The failed hidden tests of each run, by spec, and by kind of defect:

| Spec      | Hidden tests | Sixth set | Seventh set |
| :-------- | -----------: | --------: | ----------: |
| catalogue |           20 |   0, 0, 0 |     0, 0, 0 |
| cart      |           16 |   0, 0, 1 |     0, 2, 0 |
| stock     |           14 |   0, 0, 0 |     0, 0, 0 |
| pages     |           23 |   0, 0, 0 |     0, 0, 4 |
| desk      |           26 |   0, 0, 0 |     0, 0, 0 |
| form      |           25 |   0, 0, 0 |     0, 0, 0 |
| undo      |           26 |   7, 8, 2 |     2, 2, 2 |

| Defect                             | Sixth set | Seventh set |
| :--------------------------------- | --------: | ----------: |
| Stale UI after a state change      |  0 of 120 |    4 of 120 |
| Lost update from an async race     |   9 of 93 |     6 of 93 |
| UI stuck after a failure           |  8 of 123 |    2 of 123 |
| Leaked subscription after unmount  |   0 of 33 |     0 of 33 |
| Optimistic value wiped by a reload |   1 of 81 |     0 of 81 |

- **The apps are as good as the sixth set's, and the sessions worked more for them.** 16 runs with no defect
  against 17. The slip in the wording of the sixth set's undo sessions did not come back: all three undo
  sessions fail the two tests that fail in every framework, and nothing else. The first check passed in half as
  many sessions, and a session ran one command more.
- **Four of the twelve failed tests are one attribute that built and did nothing.** A pages session wrote its
  pager as `disabled=${page() <= 1 ? '' : null}`, the way an attribute is switched on and off. Thane sets
  `disabled` as a property, where the empty text is false, so neither button was ever disabled, and the guide's
  "`null` or `undefined` leaves it out" invites that form. It is a type error since
  ([below](#what-the-seventh-set-found-in-thane)).
- **The carts use `optimistic()` again.** All three read the cart with an async computed and give its optimistic
  value a key, where the three of the sixth set kept their own record of what was being saved. One of them
  shows the cart with `when(cart, ready, { loading, failed })`, in which `failed` takes the place of `ready`:
  its two failed tests are a refresh that fails and hides the lines. The guide has the form that keeps them, and
  this session did not write it.
- **THANE423 refused three times as many checks, where fewer were expected.** A write to a signal in a
  `.then()` or after an `await`, outside an action, is named by 18 of the 26 checks that failed, against 6 of
  16. The sessions of the four larger specs write their first load by hand, a `fetch` whose `.then()` writes a
  signal the page reads, meet the rule, and twelve of them then move the load into an `action()`. The
  reference apps read with an async computed and ask for it again with `reload()`, and the guide of 2,000 words
  does not lead a session there for a list that the page also changes. This is open: the rule did its work,
  since outside the undo spec no test of answers that arrive out of order failed, and it cost a session a check.
- **The other failed checks** name an unused name (in seven), a `when()` branch that is no template (THANE014,
  in six) and others once or twice. THANE421, which six checks of the sixth set named, is named by none.
- **What the set does not show.** Three runs of each spec with one model. Sixteen clean runs against seventeen is
  no difference, and twelve failed tests against eighteen is two slips against one. What it does show is which
  rule the sessions meet most and what they do next, and one form that built and was wrong.

### What the Seventh Set Found in Thane

Two things, both fixed since. The set is scored against the Thane its sessions were given (commit `2b81462`).

- **Text given to a true-or-false attribute built, and never switched it on.** `disabled`, `checked`,
  `selected`, `open`, `hidden`, `readonly`, `required`, `multiple`, `indeterminate` and `muted` are set as
  properties. On an HTML element they now take `true`, `false`, `null` or `undefined`, and text or a number is
  a type error where it is written (`TS1360`, naming `ThaneTrueOrFalse`). The guide says so beside the sentence
  about `null`.
- **THANE014's fix named the next error.** A cart wrote `` when(cart, () => html`${when(…)}`) ``, was told to
  write the template itself, which is a template holding only a `when()` and an error of its own, and passed the
  check with a condition that is always true. For a function that takes nothing and gives only a `when()`, the
  fix now names that `when()` as the branch.

The audit names one session, which counts: it stopped a shell command of its own with the client's own tool. One
undo session added a test of its own to the visible tests' file. And one pages session passed THANE423 with no
action and no async computed: it gave its callbacks by name to a helper of its own that calls `.then()`, which
the rule does not follow. Its app has no defect. No hidden test failed once and passed when it was run again.
The set cost $4.46 at list prices, and was run as the sixth ([above](#how-the-sixth-set-was-run)), with Thane
alone.

## An Eighth and a Ninth Set: Thane Alone, Around One Rule's Text

The seventh set left THANE423 open: it refused the first load of most sessions, and twelve of them moved the load
into an `action()`. On 2026-12-20 the 21 Thane sessions were run twice more, with the sixth set's model, briefs,
prompt, tests and limits.

The eighth set (commit `c188ff7`) had a fix for THANE423 that writes the load out as the async computed it
should be and says that an action loads nothing, a guide whose app is a list that loads and saves, and a
`when()` that keeps what loaded on screen when a reload fails. Its sessions left more defects than the seventh's,
and their apps show why. The ninth (commit `f624450`) is the eighth with what it found fixed.

|                                                        |  Sixth set | Seventh set | Eighth set |  Ninth set |
| :----------------------------------------------------- | ---------: | ----------: | ---------: | ---------: |
| Runs with no defect                                    |   17 of 21 |    16 of 21 |   13 of 21 |   18 of 21 |
| Hidden tests failed                                    |  18 of 450 |   12 of 450 |  19 of 450 |   6 of 450 |
| Hidden tests failed, without the undo spec             |   1 of 372 |    6 of 372 |   7 of 372 |   0 of 372 |
| Sessions whose first `./check` passed                  |   12 of 21 |     6 of 21 |   10 of 21 |   14 of 21 |
| Runs of `./check` that failed                          |   16 of 38 |    26 of 53 |   15 of 37 |    7 of 30 |
| Runs of `./test` that failed                           |    0 of 21 |     3 of 28 |    0 of 21 |    2 of 23 |
| Runs of `./check` and `./test`: median (least to most) | 2 (2 to 5) |  3 (2 to 7) | 3 (2 to 4) | 2 (2 to 5) |
| All 21 sessions: minutes                               |       21.9 |        24.8 |       40.9 |       18.6 |
| All 21 sessions: output tokens                         |    138,270 |     158,147 |    155,746 |    132,909 |
| All 21 sessions: cost                                  |      $3.84 |       $4.46 |      $4.30 |      $4.21 |

The failed hidden tests of each run, by spec, and by kind of defect:

| Spec      | Hidden tests | Sixth set | Seventh set | Eighth set | Ninth set |
| :-------- | -----------: | --------: | ----------: | ---------: | --------: |
| catalogue |           20 |   0, 0, 0 |     0, 0, 0 |    0, 0, 0 |   0, 0, 0 |
| cart      |           16 |   0, 0, 1 |     0, 2, 0 |    0, 0, 0 |   0, 0, 0 |
| stock     |           14 |   0, 0, 0 |     0, 0, 0 |    0, 0, 0 |   0, 0, 0 |
| pages     |           23 |   0, 0, 0 |     0, 0, 4 |    1, 2, 1 |   0, 0, 0 |
| desk      |           26 |   0, 0, 0 |     0, 0, 0 |    0, 0, 0 |   0, 0, 0 |
| form      |           25 |   0, 0, 0 |     0, 0, 0 |    2, 0, 1 |   0, 0, 0 |
| undo      |           26 |   7, 8, 2 |     2, 2, 2 |    3, 7, 2 |   2, 2, 2 |

| Defect                             | Sixth set | Seventh set | Eighth set | Ninth set |
| :--------------------------------- | --------: | ----------: | ---------: | --------: |
| Stale UI after a state change      |  0 of 120 |    4 of 120 |   2 of 120 |  0 of 120 |
| Lost update from an async race     |   9 of 93 |     6 of 93 |   12 of 93 |   6 of 93 |
| UI stuck after a failure           |  8 of 123 |    2 of 123 |   4 of 123 |  0 of 123 |
| Leaked subscription after unmount  |   0 of 33 |     0 of 33 |    0 of 33 |   0 of 33 |
| Optimistic value wiped by a reload |   1 of 81 |     0 of 81 |    1 of 81 |   0 of 81 |

- **The eighth set's sessions read the rule as one it is not.** Its message said that a signal is written after an
  `await` and that nothing knows which call started last. It no longer said "outside an `action()`", and its fix
  said of an action only that it loads nothing. Six sessions met it, and each took it that Thane lets no signal
  be written after an `await`. Two forms wrote their saves as async computeds, and failed three tests between
  them. Two pages sessions made an async computed for every page of the list, and each failed the test of a page
  that fails after it was left. Two undo sessions sent every answer through an `EventTarget` or a microtask, which
  the rule does not follow. Five of the six apps have no action in them.
- **The ninth set's sessions did not meet the rule at all.** The message says "outside an `action()`" again, the
  fix says that a save is `action(async () => …)`, "which may write signals after its `await`", and the guide's
  app writes a signal after an `await` in an action, with a comment that only an action does. No check of the 30
  named THANE423, 14 first checks passed where 6 and 10 had, and a session took two commands again.
- **No test failed outside the undo spec**, in 372, which is where React, Solid 2.0 and Angular stood in the
  sixth set. The six that failed are the two undo tests that fail in every framework, in each of the three undo
  sessions. Beside that set's other frameworks, which ran a day earlier with the same model and tests: 18 runs
  with no defect where Angular had 19 and React and Solid 2.0 had 18, and 132,909 output tokens where they
  wrote 114,030 to 123,375.
- **Twelve of the ninth set's 21 apps load in an action.** The forms, the pages, the undo lists, two carts and a
  desk keep what the server gave in a signal that an action writes, with a counter of their own for which answer
  is the latest. Nine read with an async computed, and three of those give it a keyed `optimistic()` value. In
  the eighth set 18 read with an async computed and six used `optimistic()`. The guide's new comment is what the
  sessions took: an action is where they put everything that waits. Every one of those twelve passes its tests
  outside undo, and the two carts written this way are 134 and 152 lines where the eighth set's three, with
  `optimistic()`, are 58 to 66. The rule no longer costs a session a check, and the load the framework gives is
  used less. A build error for a load written in an action came of this (THANE436), which has to tell a load
  from a save that writes its answer.
- **The two undo tests are not closer.** A task changed twice while its first change is being saved has to show
  the later choice whatever order the answers arrive in. Twelve Thane sessions on undo, in four sets with four
  guides, kept a record of their changes by hand, and none passed both tests. The reference app passes them by
  giving each change to `optimistic()` with a key for what it sets, and no session has written that for a list
  with undo.
- **The other failed checks of the ninth set** name an unused name (in three), a `when()` branch that is no
  template (THANE014, in three), an action whose failure nothing shows (THANE421, in two), `onMount` imported
  from the package (in two) and a signal given to `when()` without its call (THANE414, in one).
- **What the sets do not show.** Three runs of each spec with one model. Eighteen runs with no defect against
  seventeen or sixteen is no difference. Thirteen is one: two sessions of each of two specs failed in the same
  way, after reading the same sentence. What the two sets show is that a session takes a rule's text for the
  framework's rule, that a text which says less is read as forbidding more, and that the place a guide shows a
  thing being done is where a session does everything like it.

### What the Eighth Set Found in Thane

Three things, all fixed in the Thane of the ninth set.

- **A list from a computed was updated again in the middle of its own update.** A write made by a subscriber of a
  `computed()` was notified at once, where a write made by a signal's subscriber waits until every subscriber has
  run. A keyed `repeat()` over a computed writes each row's item as it updates the row, so each of those writes
  ran what was waiting: an effect, and through its write the list's update again, inside the one that was going
  on. With a row removed it threw `Cannot read properties of undefined (reading 'cleanups')`. One undo session's
  list was a computed over the loaded tasks and a log of changes that an effect settled, and one of its hidden
  tests failed on that error. The write now waits, as every subscriber's write does.
- **A failed load that nothing follows was thrown as an uncaught error.** An async computed reports a failure
  that nothing shows. It did so for one that nothing reads any more: a page that was left while it loaded. Two
  of the eighth set's failed tests are that report, in apps that showed nothing wrong. It is now made while
  something follows the computed, and the failure of one that nothing follows stays in its `error()` for what
  reads it next.
- **THANE423's text**, as above.

Of the eighth set's other failed tests, five are the sixth set's slip in the wording of a message, made again by
one undo session, and two are a pages session whose pager kept its page through a change of the search.

The audit names two sessions of the eighth set, and both count: one stopped a shell command of its own with the
client's own tool, and the other is named for an expression in a `sed` command that reads as a drive. It names
none of the ninth. No hidden test of either set failed once and passed when it was run again. Both sets were run
as the sixth ([above](#how-the-sixth-set-was-run)), with Thane alone, the eighth in three rounds of seven
sessions and the ninth in three rounds of nine, six and six. Two figures of the table follow from that and not
from the sessions. Each session of the eighth set's third round waited some minutes with nothing to do, so its
40.9 minutes are not the others' minutes. And a session that starts beside others writes the client's own
instructions to the cache, about 18,000 tokens, where one that starts later reads them: 15 sessions of the ninth
set wrote them, against 7 of each set before, which is about $0.35 of its $4.21. The eighth set cost $4.30, at
list prices.

## A Tenth Set: Five Frameworks and a Newer Model

On 2026-12-24 all 105 sessions of the sixth set were run again: the same seven specs, five frameworks, briefs,
prompts, tests and limits. Two things are different. Thane (commit `c2dcdea`) refuses a load written in an action
that the app calls itself (THANE436), which is what the ninth set left open, and its guide says at the top how a
load is written instead. And the model of the size between is a newer version than in every set before. **So this
set compares its five frameworks with each other, and no framework with its own earlier figures.**

|                                                        |   React 19 |  Solid 2.0 | ReactiveScript |      Thane | Angular 22 |
| :----------------------------------------------------- | ---------: | ---------: | -------------: | ---------: | ---------: |
| Runs with no defect                                    |   21 of 21 |   21 of 21 |       17 of 21 |   21 of 21 |   21 of 21 |
| Hidden tests failed                                    |   0 of 450 |   0 of 450 |       4 of 450 |   0 of 450 |   0 of 450 |
| Sessions whose first `./check` passed                  |   14 of 21 |   15 of 21 |        4 of 21 |   14 of 21 |   19 of 21 |
| Runs of `./check` that failed                          |    7 of 31 |    7 of 34 |       43 of 93 |    9 of 43 |    2 of 27 |
| Runs of `./test` that failed                           |    0 of 29 |    2 of 40 |       19 of 71 |    6 of 46 |    1 of 29 |
| Runs of `./check` and `./test`: median (least to most) | 2 (2 to 7) | 3 (2 to 9) |    9 (3 to 14) | 4 (2 to 8) | 2 (2 to 5) |
| Sessions that wrote tests of their own                 |    5 of 21 |   12 of 21 |       21 of 21 |   21 of 21 |    4 of 21 |
| All 21 sessions: minutes                               |       21.5 |       26.7 |           61.0 |       31.9 |       28.5 |
| All 21 sessions: output tokens                         |    168,600 |    206,870 |        326,700 |    248,176 |    198,242 |
| All 21 sessions: cost                                  |      $3.71 |      $5.58 |          $8.02 |      $6.21 |      $4.17 |
| The 21 apps: lines of code                             |      4,417 |      4,220 |          2,742 |      2,986 |      5,135 |

- **The suite is at its ceiling for React, Solid 2.0, Thane and Angular.** None of the four failed a hidden test
  in 450. ReactiveScript failed four, one each in a cart, two forms and an undo list. The two undo tests that
  failed in every framework in the sixth set pass in all 15 undo runs. The suite can no longer tell these four
  apart by their defects, and a harder one is needed to go on.
- **No Thane session loads in an action.** In the ninth set 12 of the 21 apps did, and 9 read with an async
  computed. Here all 21 read with an async computed, and no check of the 43 names THANE436: the guide says it
  before the compiler has to. The model is newer too, and the set cannot tell how much of this is the guide's.
- **Thane costs a session more than React and Angular do, and about what Solid 2.0 does.** Its sessions wrote
  1.47 times the output tokens of React's and 1.25 times those of Angular's, for apps a third shorter than React's.
  They differ in two habits. All 21 wrote tests of their own for what the visible tests leave out, where 5 React
  and 4 Angular sessions did. And 14 of the 21 opened Thane's own source in the package, the async computed and
  the action above all, where no React session and two Angular sessions opened a file of theirs. The guide says how
  a load and a save are written, and less about what happens when two of them overlap or one fails. That is open.
- **$0.40 of Thane's $6.21 is the order the sessions ran in.** Nine Thane sessions ran before all others and wrote
  the client's own instructions to its cache, about 18,600 tokens each, where the other 96 read them.
- **The failed checks of React and Solid 2.0 are the harness's, all but one.** Its settings for the two refused an
  import that ends in `.ts`, and `findLast()`, both of which a new Vite project takes. All 7 failed checks of
  React and 6 of the 7 of Solid 2.0 name only these. The settings have been put right since.
- **Thane's nine failed checks** name a failure that nothing shows (THANE420 in two, THANE421 in two), a `when()`
  written in a template of its own (THANE014, in two), an unused name (in two), a write after an `await` outside an
  action (THANE423, in one), a value that may be `null` (in one) and a slip in an edit (in one). One of the two that name THANE421 was wrong to
  ([below](#what-the-tenth-set-found-in-thane)).
- **What the set does not show.** Three runs of each cell with one model, on a suite whose author is Thane's. Four
  frameworks with no failed test are not four frameworks with no defects.

### What the Tenth Set Found in Thane

One thing, fixed since. The set is scored against the Thane its sessions were given.

- **THANE421 asked for an element that could show nothing, again.** The sixth set found this for an action that
  waits for another action. Here an action of a cart waited for an `async` function that catches its own failures
  and returns the message to show. The action was reported as one whose `error()` nothing reads, and the session
  passed the check by adding an element for an error that cannot happen. The rule now follows a function of the
  file that catches its own failures, as it does an action, and a value written as text, a number, `true` or
  `false` may be returned outside the `try`.

### How the Tenth Set Was Run

As the sixth ([above](#how-the-sixth-set-was-run)), with these differences:

- **Rounds.** Nine Thane sessions first (pages, form and undo), to see whether the change held. Then six rounds of
  15 or 17 sessions, each with all five frameworks. The rounds overlapped, with up to 30 sessions at once, so the
  minutes are a rough measure. One ReactiveScript cart waited about twelve minutes for a command of its own that
  read from a keyboard nobody was at, and its 20 minutes are in the table.
- **The audit.** Two sessions stopped a shell command of their own with the client's own tool. Four are named for
  an expression in a shell command that reads as a path. 18 read their own output where the client had saved it.
  All of them count.
- **Nothing was scored twice.** No hidden test failed once and passed when it was run again.
- **Cost.** $27.70 at list prices.

## An Eleventh and a Twelfth Set: a Longer Guide, and a Small Model

Both were run on the evening of 2026-12-24, after the tenth.

### The Eleventh: More Words About Overlapping Loads and Saves

The tenth set left one thing open: 14 of 21 Thane sessions opened the framework's source, mostly to see what
happens when two loads or two saves overlap or one fails. For the eleventh the guide said it in a list of four
points, and the 21 Thane sessions were run again with the same model. Before the first session it was fixed what
would keep the words: no more than 5 sessions that open the source, and no more than 215,000 output tokens.

| Thane, 21 sessions                    | Tenth set, the guide as it is | Eleventh set, with the four points |
| :------------------------------------ | ----------------------------: | ---------------------------------: |
| Runs with no defect                   |                      21 of 21 |                           21 of 21 |
| Hidden tests failed                   |                      0 of 450 |                           0 of 450 |
| Sessions whose first `./check` passed |                      14 of 21 |                           15 of 21 |
| Sessions that opened Thane's source   |                      14 of 21 |                           12 of 21 |
| All 21 sessions: output tokens        |                       248,176 |                            269,812 |
| All 21 sessions: cost                 |                         $6.21 |                              $6.45 |

**The words did not help, and the guide does not have them.** A session that is told how two saves are put in order
still opens the source to see it.

### The Twelfth: Five Frameworks and a Small Model

60 sessions: the four harder specs (pages, desk, form and undo), five frameworks, three runs of each, with a small
model. The suite is at its ceiling with the model of the size between, and the question was whether a smaller one
tells the frameworks apart. Thane is commit `7287d1c`, with the guide of the tenth set.

|                                                        |   React 19 |  Solid 2.0 | ReactiveScript |      Thane | Angular 22 |
| :----------------------------------------------------- | ---------: | ---------: | -------------: | ---------: | ---------: |
| Runs with no defect                                    |   11 of 12 |   12 of 12 |        2 of 12 |   10 of 12 |   11 of 12 |
| Hidden tests failed                                    |   2 of 300 |   0 of 300 |      31 of 300 |   6 of 300 |   1 of 300 |
| Sessions whose first `./check` passed                  |   12 of 12 |   12 of 12 |        1 of 12 |    5 of 12 |   12 of 12 |
| Runs of `./check` that failed                          |    0 of 12 |    0 of 13 |       30 of 53 |    8 of 20 |    0 of 13 |
| Runs of `./test` that failed                           |    0 of 12 |    0 of 12 |       34 of 50 |    2 of 15 |    1 of 13 |
| Runs of `./check` and `./test`: median (least to most) | 2 (2 to 2) | 2 (2 to 3) |    8 (3 to 15) | 3 (2 to 5) | 2 (2 to 4) |
| Minutes: median                                        |        2.8 |        2.6 |            5.0 |        3.4 |        2.4 |
| All 12 sessions: output tokens                         |    417,848 |    430,364 |        780,376 |    566,321 |    420,881 |
| All 12 sessions: cost                                  |      $0.35 |      $0.40 |          $0.81 |      $0.53 |      $0.38 |

The defects of each of a cell's three runs:

| Spec  | Hidden tests | React 19 | Solid 2.0 | ReactiveScript | Thane   | Angular 22 |
| :---- | -----------: | :------- | :-------- | :------------- | :------ | :--------- |
| pages |           23 | 0, 0, 0  | 0, 0, 0   | 0, 4, 4        | 0, 0, 0 | 0, 0, 0    |
| desk  |           26 | 0, 0, 0  | 0, 0, 0   | 4, 0, 1        | 0, 0, 0 | 0, 0, 0    |
| form  |           25 | 0, 0, 0  | 0, 0, 0   | 1, 3, 7        | 0, 0, 0 | 0, 0, 0    |
| undo  |           26 | 2, 0, 0  | 0, 0, 0   | 3, 2, 2        | 4, 0, 2 | 0, 0, 1    |

- **ReactiveScript is behind the other four, and those four are not told apart.** 10 of its 12 runs have a defect.
  Among the others the most and the least are two runs of twelve apart, which chance gives as easily.
- **Every defect of the four is in the undo list.** One Thane run left a change that the server declined in the
  list of what Undo can take back, which fails four tests. Another lost an older save that was still in the air when
  its change was undone, which fails two: the same two that one React run failed, and one of which an Angular run did.
  Each is a mistake in the app's own list of changes, which no framework keeps for it.
- **Thane costs a small model more than React does too:** 1.36 times the output tokens, and $0.53 against $0.35. The
  difference is in the first check. It passed in every session of React, Solid 2.0 and Angular, and in 5 of Thane's 12.
- **Four of those seven failed checks named THANE420 for code that was right**
  ([below](#what-the-two-sets-found-in-thane)).

### What the Two Sets Found in Thane

Four things, all fixed since. The first two were found by the eleventh set and fixed before the twelfth.

- **An async computed could load twice for one change.** It did when a `batch()`, or two writes in a row, changed two
  of the signals it reads and something read it in between.
- **A reload that failed took what was on screen away,** in a `when()` whose condition is `user.loading() && !user()`,
  "loading for the first time". It was taken for a condition that is true on every load.
- **THANE420 asked for a `failed` template that could never show.** The async computed caught its own failure and gave
  it as a part of its value, `catch (error) { return { key, problem: message(error) } }`, and the sessions rewrote
  working code to pass the check. The rule leaves such a computed alone now. One whose `catch` gives nothing, or an
  empty list, is still reported.
- **THANE421 asked for a second element for a failure that was shown.** The action's `catch` wrote the failure to a
  signal and threw it on, so that its optimistic choice was given up. It is left alone now too.

### How the Two Sets Were Run

As the tenth ([above](#how-the-tenth-set-was-run)), with these differences:

- **The prompt.** A session was started with one sentence that names a file, and read its prompt there. The prompts
  are the same as before, and the way is the same for all five frameworks.
- **The audit.** One session of the twelfth set, a Solid 2.0 undo list, read its own output where the client had saved
  it. It counts. Three of the eleventh are named for an expression in a shell command that reads as a path.
- **Nothing was scored twice,** and every run built.
- **Cost.** $6.45 for the eleventh set and $2.48 for the twelfth, at list prices.

## A Thirteenth Set: Thane Alone, With the Longer Guide

On 2026-12-25 Thane's guide went from 2,000 words to 2,900, for what the sessions of the
[agent framework benchmark](agent-framework-benchmark.md) had looked for: a whole app with routes and an API, and how to
run, build and publish one. None of these seven specs needs any of it. The set asks whether the added words do harm:
each spec once, one round of seven sessions, with the model of the tenth set.

| Seven Thane sessions, one of each spec | Tenth set, each of its three rounds | Thirteenth |
| :------------------------------------- | ----------------------------------: | ---------: |
| Runs with no defect                    |                 7 of 7, in all three |     6 of 7 |
| Hidden tests failed                    |               0 of 150, in all three |   1 of 150 |
| Sessions whose first `./check` passed  |            14 of 21, the three rounds |     5 of 7 |
| Sessions that opened Thane's source    |            14 of 21, the three rounds |     3 of 7 |
| Output tokens                          |                     77,665 to 86,201 |     74,991 |
| Cost                                   |                       $2.02 to $2.11 |      $2.11 |

- **The added words cost nothing that shows.** The seven sessions wrote a little less than any round of the tenth set and
  cost the same.
- **One hidden test failed, in the undo list,** where the defects of the twelfth set were too. The app keeps its own list
  of changes. Once the server had confirmed a delete, the app no longer found the task, and a click on Undo did nothing.
  One line of the app puts it right, and it then passes all 26. Neither Thane nor a sentence of its guide is behind it,
  and one failed test in one round is too few to say more: the two sets before with this model have none in 42 runs.
- **Four sessions needed two to four commands to read the guide.** The brief and the guide together are more than the
  client shows of one command. In the two sets before, 15 of 42 did.

The sessions ran as those of the tenth set did ([above](#how-the-tenth-set-was-run)), all seven at once. None named a
path outside its directory, no hidden test failed once and passed when it was run again, and every run built.

The minutes of a session are counted from its prompt since this set. For the first round of the eleventh they had been
counted from when the sessions were queued, and are corrected in its results.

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
bun bench/defects/harness/report.ts bench/defects/results/mid-2026-12-19c/results.json
bun bench/defects/harness/report.ts bench/defects/results/small-2026-12-24/results.json
```

The last five print the tables of this page from the scores. `bench/defects/results/` has every set: each run as
its session left it, with its run log, its reply and what the session cost.
[The README](../../bench/defects/README.md) has the commands that make a run and score it.

← [Back to Docs](../README.md)
