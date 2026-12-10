# S-infer-1: a guess in a handler makes the handler an action

The programs that ReactiveScript's scenario [S-infer-1](https://github.com/solidjs/reactivescript/blob/bbe2a189aff1a36589d45a4d5b49c00e25757e6a/scenarios/S-infer-1.md) refuses, written in Thane. A program's number is its place among the scenario's rejected variants.

## 1. UNCAUGHT_ACTION_FAILURE: refused (THANE421)

An action awaits a save that can fail, and nothing shows that it failed. A call of an action never rejects: what it threw is in the action's `error()`, and something has to read it (AC-4).

```ts
import { action, computed, defineComponent, html, when } from 'thane';
import { ask } from './prelude.js';

export const App = defineComponent('rs-infer-1-1', () => {
  const liked = computed(async (signal) => ask('liked', signal));
  const like = action(async () => {
    liked.optimistic('yes');
    await ask('like');
  });
  return html`
    <button @click=${like()}>${when(liked, (loaded) => html`<b>${loaded()}</b>`, { failed: html`<b>failed</b>` })}</button>
  `;
});
```

```text
src/main.ts:6:9 - error THANE421: `like` is an action whose `error()` nothing reads, so a call of it that fails shows nothing.
  fix: Show it where the action is called: `${when(like.error(), html`<p>Not saved</p>`)}`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane421
```

## 2. GUESS_OUTSIDE_HOLD: refused (THANE425)

An effect makes an optimistic value. An optimistic value belongs to the action that saves it (AC-2).

```ts
import { computed, defineComponent, effect, html, signal, when } from 'thane';
import { ask } from './prelude.js';

export const App = defineComponent('rs-infer-1-2', () => {
  const draft = signal('a');
  const saved = computed(async (signal) => ask('saved', signal));
  effect(() => {
    saved.optimistic(draft());
  });
  return html`${when(saved, (loaded) => html`<p>${loaded()}</p>`, { failed: html`<p>failed</p>` })}`;
});
```

```text
src/main.ts:8:11 - error THANE425: `saved.optimistic()` is not written in the function of an action, and an optimistic value belongs to the action that saves it.
  fix: Call it in the function given to `action()`: `const save = action(async () => { user.optimistic(…); await … });`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane425
```
