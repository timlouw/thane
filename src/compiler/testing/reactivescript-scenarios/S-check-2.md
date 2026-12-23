# S-check-2: an effect writing its own source

The programs that ReactiveScript's scenario [S-check-2](https://github.com/solidjs/reactivescript/blob/bbe2a189aff1a36589d45a4d5b49c00e25757e6a/scenarios/S-check-2.md) refuses, written in Thane. A program's number is its place among the scenario's rejected variants.

## 1. EFFECT_WRITES_OWN_SOURCE: correct

An effect clamps the signal it reads. Its own write runs it once more, that run writes nothing, and the view ends at `10`.

Port: `e2e/scenarios-app/ports/check-2-1.ts`

## 2. EFFECT_WRITES_OWN_SOURCE: correct

An effect writes a signal that a computed it reads is worked out from. Its own write runs it once more, that run writes nothing, and the selection is cleared once.

Port: `e2e/scenarios-app/ports/check-2-2.ts`

## 3. EFFECT_WRITES_OWN_SOURCE: refused (THANE435)

An effect adds one to the signal it reads. Its own write runs it again, and no run writes the value it read, so it would never come to rest.

```ts
import { defineComponent, effect, html, signal } from 'thane';

export const Counter = defineComponent(() => {
  const n = signal(0);
  effect(() => {
    try {
      n(n() + 1);
    } catch {
      // as the scenario's program: nothing
    }
  });
  return html`<p>${n()}</p>`;
});
```

```text
src/main.ts:7:7 - error THANE435: `n(n() + 1)` writes `n` in an effect that reads it, with another value each time: it runs again without end.
  fix: Read it without following it, `untrack(() => n())`, or write it in the handler that makes the change.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane435
```
