# S-fail-3: a root boundary for panics only: crashes are caught, failures must still be handled where they happen

The programs that ReactiveScript's scenario [S-fail-3](https://github.com/solidjs/reactivescript/blob/bbe2a189aff1a36589d45a4d5b49c00e25757e6a/scenarios/S-fail-3.md) refuses, written in Thane. A program's number is its place among the scenario's rejected variants.

## 1. UNHANDLED_FAILURE: refused (THANE420)

An async value is shown, and nothing shows that it failed. Thane has no place that catches crashes only. The failure of the value is asked for where the value is shown (AS-8).

```ts
import { computed, defineComponent, html, signal } from 'thane';
import { ask } from './prelude.js';

export const App = defineComponent('rs-fail-3-1', () => {
  const raw = signal('ok');
  const detail = computed(async (signal) => ask('detail', signal));
  return html`<div><p>${raw()}</p> <p>${detail()}</p></div>`;
});
```

```text
src/main.ts:6:9 - error THANE420: `detail` is shown in a template, and nothing shows that it failed: no `failed` template, and no read of `detail.error()`.
  fix: Give its `when()` one, `when(detail, ready, { loading, failed })`, or show `detail.error()`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane420
```
