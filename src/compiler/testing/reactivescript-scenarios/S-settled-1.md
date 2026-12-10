# S-settled-1: `onSettled` from a handler: after the change it started commits

The programs that ReactiveScript's scenario [S-settled-1](https://github.com/solidjs/reactivescript/blob/bbe2a189aff1a36589d45a4d5b49c00e25757e6a/scenarios/S-settled-1.md) refuses, written in Thane. A program's number is its place among the scenario's rejected variants.

## 1. IO_IN_REACTIVE: no equivalent

`onSettled` is called in an equation. Thane has no `onSettled`: a write is shown when it is made, and no change is waited for.

## 2. SETTLED_CLEANUP_UNOWNED: no equivalent

`onSettled`'s function returns a cleanup. Thane has no `onSettled`: a write is shown when it is made, and no change is waited for.
