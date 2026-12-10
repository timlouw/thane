# S-infer-5: a run never reads its own write

The programs that ReactiveScript's scenario [S-infer-5](https://github.com/solidjs/reactivescript/blob/bbe2a189aff1a36589d45a4d5b49c00e25757e6a/scenarios/S-infer-5.md) refuses, written in Thane. A program's number is its place among the scenario's rejected variants.

## 1. STALE_OWN_READ: correct

A handler reads a signal that it has just written. No write is held in Thane: it is there for the next read. The view shows `1 1`.

Port: `e2e/scenarios-app/ports/infer-5-1.ts`

## 2. STALE_OWN_READ: correct

An action compares, after its `await`, a signal that it wrote before it. No write is held in Thane: it is there for the next read. The read after the `await` is the value then: the save that was started last clears `busy`, and an earlier one does not.

Port: `e2e/scenarios-app/ports/infer-5-2.ts`

## 3. STALE_OWN_READ: correct

A handler reads a field of an object that it has just written. No write is held in Thane: it is there for the next read. The handler logs `Ann`.

Port: `e2e/scenarios-app/ports/infer-5-3.ts`
