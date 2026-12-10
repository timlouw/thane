# S-fail-2: failures through components: a prop's failures are checked where it is read, children's where they are rendered

The programs that ReactiveScript's scenario [S-fail-2](https://github.com/solidjs/reactivescript/blob/bbe2a189aff1a36589d45a4d5b49c00e25757e6a/scenarios/S-fail-2.md) refuses, written in Thane. A program's number is its place among the scenario's rejected variants.

## 1. UNHANDLED_FAILURE: refused (THANE420)

An async value is shown in content given to a child, and nothing shows that it failed. The failure is asked for where the value is shown, whoever places the content (AS-8).

```ts
import { computed, defineComponent, html, signal, type Fragment } from 'thane';
import { ask } from './prelude.js';

class Missing extends Error {}

const key = signal('a');
const value = computed(async (signal) => {
  if (key() === '') throw new Missing(`missing ${key()}`);
  return ask(`v:${key()}`, signal);
});

const Safe = defineComponent<{ children: Fragment }>('rs-fail-2-1-safe', ({ props }) => html`${props.children}`);

export const App = defineComponent('rs-fail-2-1', () => html`${Safe({ children: html`<p>${value()}</p>` })}`);
```

```text
src/main.ts:7:7 - error THANE420: `value` is shown in a template, and nothing shows that it failed: no `failed` template, and no read of `value.error()`.
  fix: Give its `when()` one, `when(value, ready, { loading, failed })`, or show `value.error()`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane420
```

## 2. UNHANDLED_FAILURE: refused (THANE420)

An async value is given to a child as a prop, and nothing shows that it failed. A read of the value in a child's props is a place that shows it (AS-8).

```ts
import { computed, defineComponent, html, signal } from 'thane';
import { ask } from './prelude.js';

class Missing extends Error {}

const key = signal('a');
const value = computed(async (signal) => {
  if (key() === '') throw new Missing(`missing ${key()}`);
  return ask(`v:${key()}`, signal);
});

const Panel = defineComponent<{ body: string | undefined }>(
  'rs-fail-2-2-panel',
  ({ props }) => html`<p>${props.body}</p>`,
);

export const App = defineComponent('rs-fail-2-2', () => html`${Panel({ body: value() })}`);
```

```text
src/main.ts:7:7 - error THANE420: `value` is shown in a template, and nothing shows that it failed: no `failed` template, and no read of `value.error()`.
  fix: Give its `when()` one, `when(value, ready, { loading, failed })`, or show `value.error()`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane420
```

## 3. UNHANDLED_FAILURE: misbehaves

A child shows one class of error of the async value it is given. THANE420 asks that a failure is shown somewhere, and a `failed` template is enough for it. This one tests the class of the error, so a failure of another class shows nothing: the place stays empty and nothing is reported.

Port: `e2e/scenarios-app/ports/fail-2-3.ts`

## 4. UNCAUGHT_ACTION_FAILURE: correct

A child's handler reads a prop that an async value fills. A read does not throw. The child is in the branch that `when()` shows once the value has loaded, where its prop is a `string`. When a later load fails, the `failed` template takes the place of the branch and of the child.

Port: `e2e/scenarios-app/ports/fail-2-4.ts`

## 5. UNCAUGHT_ACTION_FAILURE: refused (THANE421)

An action catches one class of error and throws the others again, and nothing shows them. What the `catch` throws again is in the action's `error()`, and something has to read it (AC-4).

```ts
import { action, defineComponent, html, signal } from 'thane';
import { ask } from './prelude.js';

class Missing extends Error {}

export const App = defineComponent('rs-fail-2-5', () => {
  const status = signal('');
  const save = action(async () => {
    try {
      await ask('save');
    } catch (e) {
      if (!(e instanceof Missing)) throw e;
      status(e.message);
    }
  });
  return html`<p @click=${save()}>${status()}</p>`;
});
```

```text
src/main.ts:8:9 - error THANE421: `save` is an action whose `error()` nothing reads, so a call of it that fails shows nothing.
  fix: Show it where the action is called: `${when(save.error(), html`<p>Not saved</p>`)}`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane421
```
