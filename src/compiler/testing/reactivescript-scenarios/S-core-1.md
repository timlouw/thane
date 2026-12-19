# S-core-1: the counter

The programs that ReactiveScript's scenario [S-core-1](https://github.com/solidjs/reactivescript/blob/bbe2a189aff1a36589d45a4d5b49c00e25757e6a/scenarios/S-core-1.md) refuses, written in Thane. A program's number is its place among the scenario's rejected variants.

## 1. W-1: refused (THANE419)

An effect writes a computed. A computed is only read (SG-1).

```ts
import { computed, defineComponent, effect, html, signal } from 'thane';

export const App = defineComponent('rs-core-1-1', () => {
  const count = signal(0);
  const double = computed(() => count() * 2);
  effect(() => {
    count();
    double(4);
  });
  return html`<p>${double()}</p>`;
});
```

```text
src/main.ts:8:5 - error THANE419: `double` is a computed and cannot be written.
  fix: Write the signal it reads (`count`) instead.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane419
```

## 2. W-2: correct

A signal is written as a statement of the component's body. A setup is a function that runs once, from top to bottom. The write is an ordinary statement, and the view starts at `1`.

Port: `e2e/scenarios-app/ports/core-1-2.ts`

## 3. C-1: refused (THANE431)

Two computeds each read the other. Written without types, the type check refuses it (TS7022: neither computed's type can be worked out). With the types written, the build refuses the first computed, which reads the second before that exists: a computed works out its value when it is made, and the read would throw JavaScript's `ReferenceError: Cannot access 'b' before initialization`.

```ts
import { computed, defineComponent, html, type ReadonlySignal } from 'thane';

export const App = defineComponent('rs-core-1-3', () => {
  const a: ReadonlySignal<number> = computed(() => b() + 1);
  const b: ReadonlySignal<number> = computed(() => a() + 1);
  return html`<p>${a()}</p>`;
});
```

```text
src/main.ts:4:52 - error THANE431: The computed `a` reads `b` as it is made, and `b` is declared after it, so the read throws.
  fix: Declare `b` above it; if `b` reads it as well, work one of the two out from the signals both read.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane431
```
