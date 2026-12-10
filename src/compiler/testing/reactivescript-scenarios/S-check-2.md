# S-check-2: an effect writing its own source

The programs that ReactiveScript's scenario [S-check-2](https://github.com/solidjs/reactivescript/blob/bbe2a189aff1a36589d45a4d5b49c00e25757e6a/scenarios/S-check-2.md) refuses, written in Thane. A program's number is its place among the scenario's rejected variants.

## 1. EFFECT_WRITES_OWN_SOURCE: correct

An effect clamps the signal it reads. An effect follows its signals between its runs and not during one, so what it writes itself does not run it again. The clamp runs once for each change, and the view ends at `10`.

Port: `e2e/scenarios-app/ports/check-2-1.ts`

## 2. EFFECT_WRITES_OWN_SOURCE: correct

An effect writes a signal that a computed it reads is worked out from. An effect follows its signals between its runs and not during one, so what it writes itself does not run it again. The selection is cleared once, and the computed keeps its value.

Port: `e2e/scenarios-app/ports/check-2-2.ts`

## 3. EFFECT_WRITES_OWN_SOURCE: correct

An effect adds one to the signal it reads. An effect follows its signals between its runs and not during one, so what it writes itself does not run it again. It runs once when it is made: the view shows `1`, and nothing loops.

Port: `e2e/scenarios-app/ports/check-2-3.ts`
