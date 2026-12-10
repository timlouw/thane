# S-await-1: `await` where a view reads it, and `await … catch` as a statement

The programs that ReactiveScript's scenario [S-await-1](https://github.com/solidjs/reactivescript/blob/bbe2a189aff1a36589d45a4d5b49c00e25757e6a/scenarios/S-await-1.md) refuses, written in Thane. A program's number is its place among the scenario's rejected variants.

## 1. AWAIT_IN_EXPRESSION: correct

An action awaits inside the expression that it writes. ReactiveScript lets a run wait only at a statement. In Thane the write is made when the `await` has answered, with the answer: the view shows `got r1`.

Port: `e2e/scenarios-app/ports/await-1-1.ts`

## 2. UNCAUGHT_ACTION_FAILURE: refused (THANE421)

An action catches one class of error and lets the others out, and nothing shows them. What the `catch` throws again is in the action's `error()`, and something has to read it (AC-4).

```ts
import { action, defineComponent, html, signal } from 'thane';
import { ask } from './prelude.js';

class Declined extends Error {}

export const App = defineComponent('rs-await-1-2', () => {
  const status = signal('');
  const place = action(async () => {
    const r = await ask('checkout').catch((e: unknown) => {
      if (e instanceof Declined) return 'declined';
      throw e;
    });
    status(`got ${r}`);
  });
  return html`<p @click=${place()}>${status()}</p>`;
});
```

```text
src/main.ts:8:9 - error THANE421: `place` is an action whose `error()` nothing reads, so a call of it that fails shows nothing.
  fix: Show it where the action is called: `${when(place.error(), html`<p>Not saved</p>`)}`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane421
```
