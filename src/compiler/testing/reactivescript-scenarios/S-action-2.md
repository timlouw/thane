# S-action-2: `until`: a guess cannot confirm itself; the truth that flips the wait reveals with the action

The programs that ReactiveScript's scenario [S-action-2](https://github.com/solidjs/reactivescript/blob/bbe2a189aff1a36589d45a4d5b49c00e25757e6a/scenarios/S-action-2.md) refuses, written in Thane. A program's number is its place among the scenario's rejected variants.

## 1. IO_IN_REACTIVE: no equivalent

`until` is called in an equation. Thane has no `until`, an action waiting for a condition over signals.

## 2. UNTIL_PREDICATE: no equivalent

`until` is given a value and no function. Thane has no `until`, an action waiting for a condition over signals.

## 3. REACTIVE_WRITE_IN_OWNED_SCOPE: no equivalent

`until`'s condition writes. Thane has no `until`, an action waiting for a condition over signals.

## 4. UNCAUGHT_ACTION_FAILURE: no equivalent

`until`'s condition reads a value that can fail. Thane has no `until`, an action waiting for a condition over signals.
