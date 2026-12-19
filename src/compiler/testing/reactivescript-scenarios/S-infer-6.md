# S-infer-6: a write after an await is not built from a read before it

The programs that ReactiveScript's scenario [S-infer-6](https://github.com/solidjs/reactivescript/blob/bbe2a189aff1a36589d45a4d5b49c00e25757e6a/scenarios/S-infer-6.md) refuses, written in Thane. A program's number is its place among the scenario's rejected variants.

## 1. STALE_WRITE_BACK: refused (THANE422)

An action reads a signal, awaits, and writes the signal from what it read. A write after an `await` reads the signal again (AC-5).

```ts
import { action, defineComponent, html, signal, when } from 'thane';
import { ask } from './prelude.js';

export const App = defineComponent('rs-infer-6-1', () => {
  const text = signal('');
  const add = action(async (x: string) => {
    const before = text();
    await ask(x).catch(() => '');
    text(before + x);
  });
  return html`<button @click=${add('a')}>log: ${text()}</button>${when(add.error(), html`<p>failed</p>`)}`;
});
```

```text
src/main.ts:9:5 - error THANE422: `text(before + x)` writes `text` from `before`, which was read before the `await`: a change made while it waited is lost.
  fix: Read the signal again after the `await`, in the write: `text(text() + x)`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane422
```

## 2. STALE_WRITE_BACK: refused (THANE422)

The same over a list, with a first write before the `await`. The write before the `await` is accepted, and the one after it is refused (AC-5).

```ts
import { action, defineComponent, html, signal, when } from 'thane';
import { ask } from './prelude.js';

export const App = defineComponent('rs-infer-6-2', () => {
  const items = signal<string[]>([]);
  const add = action(async (x: string) => {
    const before = items();
    items([...before, `${x}…`]);
    await ask(x).catch(() => '');
    items([...before, x]);
  });
  return html`<button @click=${add('a')}>${items().length}</button>${when(add.error(), html`<p>failed</p>`)}`;
});
```

```text
src/main.ts:10:5 - error THANE422: `items([...before, x])` writes `items` from `before`, which was read before the `await`: a change made while it waited is lost.
  fix: Read the signal again after the `await`, in the write: `items([...items(), x])`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane422
```

## 3. STALE_WRITE_BACK: refused (THANE422)

The same through a field of what was read. A field of the value read before the `await` is the old value too (AC-5).

```ts
import { action, defineComponent, html, signal, when } from 'thane';
import { ask } from './prelude.js';

export const App = defineComponent('rs-infer-6-3', () => {
  const detail = signal({ id: 1, title: 'a' });
  const rename = action(async (t: string) => {
    const d = detail();
    await ask(t).catch(() => '');
    detail({ id: d.id, title: t });
  });
  return html`<button @click=${rename('b')}>${detail().title}</button>${when(rename.error(), html`<p>failed</p>`)}`;
});
```

```text
src/main.ts:9:5 - error THANE422: `detail({ id: d.id, title: t })` writes `detail` from `d`, which was read before the `await`: a change made while it waited is lost.
  fix: Read the signal again after the `await`, in the write: `detail({ id: detail().id, title: t })`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane422
```
