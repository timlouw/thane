# S-fail-1: typed failures: each typed boundary takes its class, another class passes it

The programs that ReactiveScript's scenario [S-fail-1](https://github.com/solidjs/reactivescript/blob/bbe2a189aff1a36589d45a4d5b49c00e25757e6a/scenarios/S-fail-1.md) refuses, written in Thane. A program's number is its place among the scenario's rejected variants.

## 1. UNHANDLED_FAILURE: misbehaves

A loaded value has a place for each of two classes of error, and none for a third. THANE420 asks that a failure is shown somewhere, and a `failed` template is enough for it. This one tests the class of the error, so a failure of another class shows nothing: the place stays empty and nothing is reported.

Port: `e2e/scenarios-app/ports/fail-1-1.ts`

## 2. UNHANDLED_FAILURE: misbehaves

A loaded value has a place for one class of error of three. THANE420 asks that a failure is shown somewhere, and a `failed` template is enough for it. This one tests the class of the error, so a failure of another class shows nothing: the place stays empty and nothing is reported.

Port: `e2e/scenarios-app/ports/fail-1-2.ts`

## 3. CATCH_NOT_ON_AWAIT: no equivalent

A `catch` on a read of a value, in the view. `value catch …` is ReactiveScript syntax for a read that may throw. A read of an async computed in Thane does not throw: it gives the value or `undefined`, and the failure is in `error()`.

## 4. NOT_AN_ERROR_CLASS: refused (TS2304)

A failure is tested against a class that nothing declares. The type check knows every name.

```ts
import { computed, defineComponent, html, signal, when } from 'thane';
import { ask } from './prelude.js';

export const App = defineComponent('rs-fail-1-4', () => {
  const id = signal(1);
  const user = computed(async (signal) => ask(`u:${id()}`, signal));
  const failed = html`${when(user.error() instanceof Missing, html`<p>missing</p>`)}`;
  return html`${when(user, (loaded) => html`<p>${loaded()}</p>`, { failed })}`;
});
```

```text
src/main.ts:7:54 - error TS2304: Cannot find name 'Missing'.
```

## 5. ROW_NARROWER_THAN_INFERRED: no equivalent

A declared type leaves out one of the errors a value can fail with. Thane's types do not say what an async computed fails with: `error()` is `unknown`.
