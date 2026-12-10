# S-action-1: try/catch in an action: the catch is still the action's change

The programs that ReactiveScript's scenario [S-action-1](https://github.com/solidjs/reactivescript/blob/bbe2a189aff1a36589d45a4d5b49c00e25757e6a/scenarios/S-action-1.md) refuses, written in Thane. A program's number is its place among the scenario's rejected variants.

## 1. UNCAUGHT_ACTION_FAILURE: refused (THANE421)

An action awaits a save that can fail, and nothing shows that it failed. What a call threw is in the action's `error()`, and something has to read it (AC-4).

```ts
import { action, computed, defineComponent, html, signal, when } from 'thane';
import { ask } from './prelude.js';

export const App = defineComponent('rs-action-1-1', () => {
  const cart = computed(async (signal) => ask<number[]>('cart', signal));
  const status = signal('');
  const placeOrder = action(async () => {
    cart.optimistic([]);
    status('placing');
    await ask('checkout');
    status('ok');
  });
  return html`
    <p @click=${placeOrder()}>
      ${when(cart, (loaded) => html`<b>${loaded().length}</b>`, { failed: html`<b>failed</b>` })} items / ${status()}
    </p>
  `;
});
```

```text
src/main.ts:7:9 - error THANE421: `placeOrder` is an action whose `error()` nothing reads, so a call of it that fails shows nothing.
  fix: Show it where the action is called: `${when(placeOrder.error(), html`<p>Not saved</p>`)}`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane421
```

## 2. UNCAUGHT_ACTION_FAILURE: refused (THANE421)

An action catches a failure and throws another, and nothing shows it. What the action throws from its `catch` is a failure of the call like any other (AC-4).

```ts
import { action, defineComponent, html, signal } from 'thane';
import { ask } from './prelude.js';

class Declined extends Error {}

export const App = defineComponent('rs-action-1-2', () => {
  const status = signal('');
  const placeOrder = action(async () => {
    try {
      await ask('checkout');
    } catch (e) {
      throw new Declined((e as Error).message);
    }
    status('ok');
  });
  return html`<p @click=${placeOrder()}>${status()}</p>`;
});
```

```text
src/main.ts:8:9 - error THANE421: `placeOrder` is an action whose `error()` nothing reads, so a call of it that fails shows nothing.
  fix: Show it where the action is called: `${when(placeOrder.error(), html`<p>Not saved</p>`)}`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane421
```
