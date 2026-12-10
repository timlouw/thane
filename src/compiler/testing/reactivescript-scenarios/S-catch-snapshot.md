# S-catch-snapshot: a read in a handler is a snapshot: the committed value while a question is out, and a failure it can catch

The programs that ReactiveScript's scenario [S-catch-snapshot](https://github.com/solidjs/reactivescript/blob/bbe2a189aff1a36589d45a4d5b49c00e25757e6a/scenarios/S-catch-snapshot.md) refuses, written in Thane. A program's number is its place among the scenario's rejected variants.

## 1. CATCH_NOT_ON_AWAIT: no equivalent

A `catch` on a read of a value. `value catch …` is ReactiveScript syntax for a read that may throw. A read of an async computed in Thane does not throw: it gives the value or `undefined`, and the failure is in `error()`.
