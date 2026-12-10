# S-region-6: lifted calls vs instantiation

The programs that ReactiveScript's scenario [S-region-6](https://github.com/solidjs/reactivescript/blob/bbe2a189aff1a36589d45a4d5b49c00e25757e6a/scenarios/S-region-6.md) refuses, written in Thane. A program's number is its place among the scenario's rejected variants.

## 1. SNAPSHOT_ARGUMENT: refused (THANE417)

A function that sets up an effect is given one read of a signal, and its result is shown. A setup variable filled from a signal and shown in the template does not update (SG-2).

```ts
import { defineComponent, effect, html, signal } from 'thane';
import { log } from './prelude.js';

export const App = defineComponent('rs-region-6-1', () => {
  const watch = (v: number) => {
    effect(() => log(v));
    return v;
  };
  const n = signal(1);
  const w = watch(n());
  return html`<p @click=${n(n() + 1)}>${w}</p>`;
});
```

```text
src/main.ts:11:41 - error THANE417: `w` was read once from `n()` in setup and will not update.
  fix: Read `watch(n())` in the template, or make `w` a `computed`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane417
```

## 2. E-9: correct

A function that makes a signal is called in the view. The binding calls the function again for each change of `n`, and the view shows `n`. Each call makes a new signal, so one made there holds nothing from one change to the next.

Port: `e2e/scenarios-app/ports/region-6-2.ts`
