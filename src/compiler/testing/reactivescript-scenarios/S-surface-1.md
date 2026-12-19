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
  fix: Make `n` a `computed` of its own, or write it in the handler or action that makes the change.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane418
```

## 3. SNAPSHOT_INITIALIZER: refused (THANE417)

A signal starts from a read of another signal. `signal(form().email)` reads `form` once, as the setup runs, and the view would keep `a@x` when `form` changes. The build refuses it: a value that starts from another signal and is then written is `linked(() => form().email)`, which follows it (SG-4), and `untrack()` around the read says that once is meant.

```ts
import { defineComponent, html, signal } from 'thane';

export const App = defineComponent('rs-surface-1-3', () => {
  const form = signal({ email: 'a@x' });
  const email = signal(form().email);
  return html`<p @click=${form({ email: 'b@x' })}>${email()}</p>`;
});
```

```text
src/main.ts:5:17 - error THANE417: `signal(form().email)` reads `form()` once, in setup, and will not follow it.
  fix: Write `linked(() => form().email)`, which follows it and can still be written, or `untrack()` the read if once is meant.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane417
```
