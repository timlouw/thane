# S-store-3: a keyed collection reconciles: rows keep identity across a new result

The programs that ReactiveScript's scenario [S-store-3](https://github.com/solidjs/reactivescript/blob/bbe2a189aff1a36589d45a4d5b49c00e25757e6a/scenarios/S-store-3.md) refuses, written in Thane. A program's number is its place among the scenario's rejected variants.

## 1. UNSTABLE_LIST_IDENTITY: correct

A list of records that are made anew on each change, with no key. Without a key a row stays with its position: the first row's element is the same one after the change, and the second row's text is updated.

Port: `e2e/scenarios-app/ports/store-3-1.ts`
