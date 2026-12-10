# S-infer-8: a held write the next run computes from

The programs that ReactiveScript's scenario [S-infer-8](https://github.com/solidjs/reactivescript/blob/bbe2a189aff1a36589d45a4d5b49c00e25757e6a/scenarios/S-infer-8.md) refuses, written in Thane. A program's number is its place among the scenario's rejected variants.

## 1. STALE_NEXT_READ: correct

A handler adds one to a counter and calls an action, and is clicked again before the action has answered. No write is held in Thane: it is there for the next read. The second click reads `1` and makes `2`: the two cards have two ids.

Port: `e2e/scenarios-app/ports/infer-8-1.ts`

## 2. STALE_NEXT_READ: correct

An action adds one to a signal and then waits, and is called again while it waits. No write is held in Thane: it is there for the next read. The second call goes from `2` to `3`.

Port: `e2e/scenarios-app/ports/infer-8-2.ts`

## 3. STALE_NEXT_READ: correct

A handler writes a counter from itself beside a plain read of it, and is clicked twice. No write is held in Thane: it is there for the next read. The two clicks make `1` and `2`.

Port: `e2e/scenarios-app/ports/infer-8-3.ts`
