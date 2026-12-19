# S-check-1: the checker: what it accepts, and one program per diagnostic

The programs that ReactiveScript's scenario [S-check-1](https://github.com/solidjs/reactivescript/blob/bbe2a189aff1a36589d45a4d5b49c00e25757e6a/scenarios/S-check-1.md) refuses, written in Thane. A program's number is its place among the scenario's rejected variants.

## 2. CYCLE: refused (THANE431)

Two computeds read each other in branches that no run takes together. ReactiveScript refuses the cycle though no run closes it. Thane refuses the first computed once the types are written (TS7022 without them), as in S-core-1.3: it reads the second as it is made, in a branch, before the second exists. Declared the other way round, the program would run, and the build refuses it all the same: the computed declared first reads the other in a branch, and a read in a branch is reported whichever run takes it. So Thane refuses it in either order, as ReactiveScript does.

```ts
import { computed, defineComponent, html, signal, type ReadonlySignal } from 'thane';

export const App = defineComponent('rs-check-1-2', () => {
  const m = signal(true);
  const a: ReadonlySignal<number> = computed(() => (m() ? b() : 1));
  const b: ReadonlySignal<number> = computed(() => (m() ? 2 : a()));
  return html`<p @click=${m(!m())}>${a()} ${b()}</p>`;
});
```

```text
src/main.ts:5:59 - error THANE431: The computed `a` reads `b` as it is made, and `b` is declared after it, so the read throws.
  fix: Declare `b` above it; if `b` reads it as well, work one of the two out from the signals both read.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane431
```

## 3. CYCLE: no equivalent

A cycle through `pre` of another equation. Thane has no `pre`, the value an equation had before its last change.

## 4. PRE_OF_NON_REACTIVE: no equivalent

`pre` of a function. Thane has no `pre`, the value an equation had before its last change.

## 5. ROW_NARROWER_THAN_INFERRED: refused (TS2322)

An async value is declared with a type that leaves out that it may still be loading. An async computed is an `AsyncComputed<string>`, whose value is `string | undefined`, and that is not a `ReadonlySignal<string>`. THANE420 is reported too: nothing shows that the value failed.

```ts
import { computed, defineComponent, html, signal, when, type ReadonlySignal } from 'thane';
import { ask } from './prelude.js';

export const App = defineComponent('rs-check-1-5', () => {
  const id = signal(1);
  const user: ReadonlySignal<string> = computed(async (signal) => ask(`u:${id()}`, signal));
  return html`<p>${user()}</p>`;
});
```

```text
src/main.ts:6:9 - error THANE420: `user` is shown in a template, and nothing shows that it failed: no `failed` template, and no read of `user.error()`.
  fix: Give its `when()` one, `when(user, ready, { loading, failed })`, or show `user.error()`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane420
src/main.ts:6:9 - error TS2322: Type 'AsyncComputed<string>' is not assignable to type 'ReadonlySignal<string>'.
  Types of property 'subscribe' are incompatible.
    Type '(callback: (value: string | undefined) => void, skipInitial?: boolean | undefined) => () => void' is not assignable to type '(callback: (value: string) => void, skipInitial?: boolean | undefined) => () => void'.
      Types of parameters 'callback' and 'callback' are incompatible.
        Types of parameters 'value' and 'value' are incompatible.
          Type 'string | undefined' is not assignable to type 'string'.
            Type 'undefined' is not assignable to type 'string'.
```

## 8. ARGUMENT_COUNT: refused (TS2554)

A function that takes one argument is called with two. The type check counts the arguments of every call.

```ts
import { defineComponent, html, signal } from 'thane';

export const App = defineComponent('rs-check-1-8', () => {
  const n = signal(0);
  const go = (by: number) => n(n() + by);
  return html`<button @click=${go(1, 2)}>${n()}</button>`;
});
```

```text
src/main.ts:6:38 - error TS2554: Expected 1 arguments, but got 2.
```

## 10. ACTION_CALLED_IN_OWNED_SCOPE: refused (THANE418)

A computed calls a function that writes a signal. A computed works out its value and writes no signal (SG-3), and the build follows a function of the file that the computed calls, one call deep. A function of another module is not followed: a development build throws when the computed runs it, and names the computed.

```ts
import { computed, defineComponent, html, signal } from 'thane';

export const App = defineComponent('rs-check-1-10', () => {
  const n = signal(1);
  const bump = () => n(n() + 1);
  const x = computed(() => bump());
  return html`<p>${x()} ${n()}</p>`;
});
```

```text
src/main.ts:6:28 - error THANE418: `bump()` writes `n` inside the computed `x`, which only works out its value.
  fix: Make `n` a `computed` of its own, or write it in the handler or action that makes the change.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane418
```

## 11. IO_IN_FN: correct

A function that the view calls also logs. A binding runs when it is made and once for each change of what it read: the log has one line for each value.

Port: `e2e/scenarios-app/ports/check-1-11.ts`

## 12. REACTIVE_WRITE_IN_OWNED_SCOPE: correct

A function made in the component's body writes a signal. This is how a handler is written in Thane. The setup is not followed, and the function writes when it is called.

Port: `e2e/scenarios-app/ports/check-1-12.ts`

## 13. ASYNC_STORE_SETTER: no equivalent

A draft block asks its question again. Thane has no draft blocks: a signal is written whole.

## 14. WRITE_TO_NON_SOURCE: refused (THANE419)

A handler writes a computed. A computed is only read (SG-1).

```ts
import { computed, defineComponent, html, signal } from 'thane';

export const App = defineComponent('rs-check-1-14', () => {
  const n = signal(1);
  const double = computed(() => n() * 2);
  return html`<button @click=${double(4)}>${double()}</button>`;
});
```

```text
src/main.ts:6:32 - error THANE419: `double` is a computed and cannot be written.
  fix: Write the signal it reads (`n`) instead.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane419
```

## 15. GUESS_OUTSIDE_HOLD: refused (THANE425)

An effect makes an optimistic value. An optimistic value belongs to the action that saves it (AC-2).

```ts
import { computed, defineComponent, effect, html, signal, when } from 'thane';
import { ask } from './prelude.js';

export const App = defineComponent('rs-check-1-15', () => {
  const name = signal('Ann');
  const shown = computed(async (signal) => ask(`shown:${name()}`, signal));
  effect(() => {
    name();
    shown.optimistic('Zed');
  });
  return html`${when(shown, (loaded) => html`<p>${loaded}</p>`, { failed: html`<p>failed</p>` })}`;
});
```

```text
src/main.ts:9:11 - error THANE425: `shown.optimistic()` is not written in the function of an action, and an optimistic value belongs to the action that saves it.
  fix: Call it in the function given to `action()`: `const save = action(async () => { shown.optimistic(…); await … });`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane425
```

## 16. INVALID_REFRESH_TARGET: refused (TS2339)

A plain signal is asked to load again. Only an async computed has `reload()`.

```ts
import { defineComponent, html, signal } from 'thane';

export const App = defineComponent('rs-check-1-16', () => {
  const base = signal(1);
  return html`<button @click=${base.reload()}>${base()}</button>`;
});
```

```text
src/main.ts:5:37 - error TS2339: Property 'reload' does not exist on type 'Signal<number>'.
```

## 17. INVALID_AFFECTS_TARGET: refused (TS2339)

An action reloads one of its arguments, which is a number. ReactiveScript's `affects` is `reload()` in a Thane action, and only an async computed has it.

```ts
import { action, defineComponent, html, when } from 'thane';

export const App = defineComponent('rs-check-1-17', () => {
  const go = action(async (n: number) => {
    n.reload();
  });
  return html`<p @click=${go(1)}>x</p>${when(go.error(), html`<p>failed</p>`)}`;
});
```

```text
src/main.ts:5:7 - error TS2339: Property 'reload' does not exist on type 'number'.
```
