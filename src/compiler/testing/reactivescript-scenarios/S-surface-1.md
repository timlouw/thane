# S-surface-1: the concrete surface: types, imports, handlers, templates, `await*`

The programs that ReactiveScript's scenario [S-surface-1](https://github.com/solidjs/reactivescript/blob/bbe2a189aff1a36589d45a4d5b49c00e25757e6a/scenarios/S-surface-1.md) refuses, written in Thane. A program's number is its place among the scenario's rejected variants.

## 1. IO-2: correct

A computed logs. A computed runs when it is made and once for each change of what it read: the log has one line for each value.

Port: `e2e/scenarios-app/ports/surface-1-1.ts`

## 2. W-2: refused (THANE418)

A computed writes a signal. A computed works out its value and writes no signal (SG-3).

```ts
import { computed, defineComponent, html, signal } from 'thane';

export const App = defineComponent('rs-surface-1-2', () => {
  const n = signal(1);
  const m = computed(() => n(2));
  return html`<p>${m()}</p>`;
});
```

```text
src/main.ts:5:28 - error THANE418: `n(2)` writes a signal inside the computed `m`, which only works out its value.
  fix: Make `n` a `computed` of its own, or write it in an `effect()`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane418
```

## 3. SNAPSHOT_INITIALIZER: misbehaves

A signal starts from a read of another signal. `signal(form().email)` reads once, and nothing says so: THANE417 is about a variable that a template shows, not about a signal's first value. The view keeps `a@x` when `form` changes. `linked(() => form().email)` follows it (SG-4).

Port: `e2e/scenarios-app/ports/surface-1-3.ts`
