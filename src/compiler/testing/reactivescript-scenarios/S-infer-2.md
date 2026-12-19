# S-infer-2: a write and an await make an action; an early write must say what it means

The programs that ReactiveScript's scenario [S-infer-2](https://github.com/solidjs/reactivescript/blob/bbe2a189aff1a36589d45a4d5b49c00e25757e6a/scenarios/S-infer-2.md) refuses, written in Thane. A program's number is its place among the scenario's rejected variants.

## 1. HELD_WRITE: refused (THANE423)

A handler writes a signal, awaits a save, and writes the signal again. ReactiveScript refuses the first write, which it would hold until the save answers. Thane holds no write and refuses the second: a write after an `await` belongs to an action (AC-6). In `action()`, `saving` shows at once.

```ts
import { defineComponent, html, signal } from 'thane';
import { ask } from './prelude.js';

export const App = defineComponent('rs-infer-2-1', () => {
  const status = signal('');
  const save = async () => {
    status('saving');
    const r = await ask('save').catch((e: Error) => e.message);
    status(r);
  };
  return html`<button @click=${save}>status: ${status()}</button>`;
});
```

```text
src/main.ts:9:5 - error THANE423: `status(r)` writes a signal after an `await`, outside an action: nothing knows which call was started last, or that one failed.
  fix: Load the value with `computed(async (signal) => …)` and drop the signals written here; an `action()` is for saving a change the user makes.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane423
```

## 2. HELD_WRITE: refused (THANE423)

The same, with the first write in a function that the handler calls. The write after the `await` is refused, as in the first program.

```ts
import { defineComponent, html, signal } from 'thane';
import { ask } from './prelude.js';

export const App = defineComponent('rs-infer-2-2', () => {
  const saving = signal(false);
  const save = async () => {
    const start = () => {
      saving(true);
    };
    start();
    await ask('save').catch(() => null);
    saving(false);
  };
  return html`<button @click=${save}>${saving() ? 'saving' : 'idle'}</button>`;
});
```

```text
src/main.ts:12:5 - error THANE423: `saving(false)` writes a signal after an `await`, outside an action: nothing knows which call was started last, or that one failed.
  fix: Load the value with `computed(async (signal) => …)` and drop the signals written here; an `action()` is for saving a change the user makes.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane423
```
