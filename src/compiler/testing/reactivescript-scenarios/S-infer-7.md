# S-infer-7: after the await, an answer takes only what is the server's

The programs that ReactiveScript's scenario [S-infer-7](https://github.com/solidjs/reactivescript/blob/bbe2a189aff1a36589d45a4d5b49c00e25757e6a/scenarios/S-infer-7.md) refuses, written in Thane. A program's number is its place among the scenario's rejected variants.

## 1. STALE_CAPTURE: refused (THANE419)

An action writes into a loaded list, after its `await`, a row it was given at the click. What is loaded is an async computed, which cannot be written (AS-5). An action shows its change with `optimistic()`, and the computed loads again when the action has finished.

```ts
import { action, computed, defineComponent, html, when } from 'thane';
import { ask } from './prelude.js';

type Row = { id: number; title: string };

export const App = defineComponent('rs-infer-7-1', () => {
  const rows = computed(async (signal) => ask<Row[]>('rows', signal).catch(() => []));
  const keep = action(async (row: Row) => {
    await ask('move').catch(() => '');
    rows([...(rows() ?? []), row]);
  });
  return html`<button @click=${keep({ id: 1, title: 'a' })}>go</button>${when(keep.error(), html`<p>failed</p>`)}`;
});
```

```text
src/main.ts:10:5 - error THANE419: `rows` is a computed and cannot be written.
  fix: Write a signal it is worked out from instead.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane419
```

## 2. STALE_CAPTURE: refused (THANE419)

The same, with a row read from the list before the `await`. What is loaded is an async computed, which cannot be written (AS-5). An action shows its change with `optimistic()`, and the computed loads again when the action has finished.

```ts
import { action, computed, defineComponent, html, when } from 'thane';
import { ask } from './prelude.js';

type Row = { id: number; title: string };

export const App = defineComponent('rs-infer-7-2', () => {
  const rows = computed(async (signal) => ask<Row[]>('rows', signal).catch(() => []));
  const dup = action(async (i: number) => {
    const first = rows()?.[i];
    await ask('dup').catch(() => '');
    rows(first ? [first, ...(rows() ?? [])] : rows());
  });
  return html`<button @click=${dup(0)}>go</button>${when(dup.error(), html`<p>failed</p>`)}`;
});
```

```text
src/main.ts:11:5 - error THANE419: `rows` is a computed and cannot be written.
  fix: Write a signal it is worked out from instead.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane419
```

## 3. STALE_CAPTURE: refused (THANE419)

An action copies, after its `await`, a row of one loaded list into another. What is loaded is an async computed, which cannot be written (AS-5). An action shows its change with `optimistic()`, and the computed loads again when the action has finished.

```ts
import { action, computed, defineComponent, html, when } from 'thane';
import { ask } from './prelude.js';

export const App = defineComponent('rs-infer-7-3', () => {
  const todo = computed(async (signal) => ask('todo', signal).catch(() => ''));
  const done = computed(async (signal) => ask('done', signal).catch(() => ''));
  const finish = action(async (id: number) => {
    await ask(`move${id}`).catch(() => '');
    const row = todo();
    done(`${done()}${row}`);
  });
  return html`
    <button @click=${finish(1)}>${todo()} ${done()}</button>
    ${when(todo.error() || done.error() || finish.error(), html`<p>failed</p>`)}
  `;
});
```

```text
src/main.ts:10:5 - error THANE419: `done` is a computed and cannot be written.
  fix: Write a signal it is worked out from instead.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane419
```
