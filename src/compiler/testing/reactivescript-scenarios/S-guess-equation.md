# S-guess-equation: a guess over an equation, and over a prop through one

The programs that ReactiveScript's scenario [S-guess-equation](https://github.com/solidjs/reactivescript/blob/bbe2a189aff1a36589d45a4d5b49c00e25757e6a/scenarios/S-guess-equation.md) refuses, written in Thane. A program's number is its place among the scenario's rejected variants.

## 1. WRITE_TO_NON_SOURCE: refused (THANE419)

A handler writes a computed. A computed is only read (SG-1).

```ts
import { computed, defineComponent, html, signal } from 'thane';

export const App = defineComponent('rs-guess-equation-1', () => {
  const name = signal('Ann');
  const upper = computed(() => name().toUpperCase());
  return html`<button @click=${upper('X')}>${upper()}</button>`;
});
```

```text
src/main.ts:6:32 - error THANE419: `upper` is a computed and cannot be written.
  fix: Write the signal it reads (`name`) instead.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane419
```

## 2. WRITE_TO_NON_SOURCE: refused (TS2339)

A child's action puts an optimistic value over a prop. The prop is text, and only an async computed has `optimistic()`.

```ts
import { action, defineComponent, html, when } from 'thane';
import { ask } from './prelude.js';

const Title = defineComponent<{ title: string }>('rs-guess-equation-2-title', ({ props }) => {
  const rename = action(async (t: string) => {
    props.title.optimistic(t);
    await ask('x').catch(() => null);
  });
  return html`<button @click=${rename('Bob')}>${props.title}</button>${when(rename.error(), html`<p>failed</p>`)}`;
});

export const App = defineComponent('rs-guess-equation-2', () => html`${Title({ title: 'Ann' })}`);
```

```text
src/main.ts:6:17 - error TS2339: Property 'optimistic' does not exist on type 'string'.
```

## 3. GUESS_ON_DEFERRED: no equivalent

An optimistic value over a deferred equation. Thane has no deferred values.

## 4. GUESS_WHILE_LOADING: misbehaves

An action makes an optimistic value from the value on screen, while a new value loads. The value given is `6`, worked out from the old answer `5`. It stays over the new answer `40` until the save has finished and the value has loaded again. An optimistic value given as a function is applied over each value that loads (AC-3), and nothing refuses the other form here.

Port: `e2e/scenarios-app/ports/guess-equation-4.ts`
