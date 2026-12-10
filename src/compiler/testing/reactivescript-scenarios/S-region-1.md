# S-region-1: a branch with a source resets on re-entry

The programs that ReactiveScript's scenario [S-region-1](https://github.com/solidjs/reactivescript/blob/bbe2a189aff1a36589d45a4d5b49c00e25757e6a/scenarios/S-region-1.md) refuses, written in Thane. A program's number is its place among the scenario's rejected variants.

## 1. W-1: refused (THANE419)

A handler writes a computed. A computed is only read (SG-1).

```ts
import { computed, defineComponent, html, signal, when } from 'thane';

export const App = defineComponent('rs-region-1-1', () => {
  const open = signal(true);
  const total = computed(() => 1);
  return html`<div @click=${total(2)}>${when(open(), html`<p>${total()}</p>`)}</div>`;
});
```

```text
src/main.ts:6:29 - error THANE419: `total` is a computed and cannot be written.
  fix: Write a signal it is worked out from instead.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane419
```
