# S-destructuring: a destructured name keeps updating; a destructured local is a snapshot

The programs that ReactiveScript's scenario [S-destructuring](https://github.com/solidjs/reactivescript/blob/bbe2a189aff1a36589d45a4d5b49c00e25757e6a/scenarios/S-destructuring.md) refuses, written in Thane. A program's number is its place among the scenario's rejected variants.

## 1. PARSE: refused (TS2462)

A rest element that is not the last of its pattern. JavaScript's own rule, which the type check reports.

```ts
import { computed, defineComponent, html, signal } from 'thane';

export const App = defineComponent('rs-destructuring-1', () => {
  const pair = signal({ a: 1, b: 2 });
  const a = computed(() => {
    const { ...rest, a } = pair();
    return a;
  });
  return html`<p>${a()}</p>`;
});
```

```text
src/main.ts:6:16 - error TS2462: A rest element must be last in a destructuring pattern.
```

## 2. WRITE_TO_NON_SOURCE: refused (THANE419)

A handler writes a name taken out of a signal's object. A name that follows a field of a signal's value is a computed in Thane, and a computed is only read (SG-1).

```ts
import { computed, defineComponent, html, signal } from 'thane';

export const App = defineComponent('rs-destructuring-2', () => {
  const pair = signal({ a: 1, b: 2 });
  const a = computed(() => pair().a);
  return html`<button @click=${a(5)}>${a()}</button>`;
});
```

```text
src/main.ts:6:32 - error THANE419: `a` is a computed and cannot be written.
  fix: Write the signal it reads (`pair`) instead.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane419
```

## 3. WRITE_TO_NON_SOURCE: refused (THANE419)

A handler writes the rest of a signal's object. The rest is a computed too. Thane has no write to one field: the signal is written whole.

```ts
import { computed, defineComponent, html, signal } from 'thane';

export const App = defineComponent('rs-destructuring-3', () => {
  const pair = signal({ a: 1, b: 2 });
  const a = computed(() => pair().a);
  const rest = computed(() => ({ b: pair().b }));
  return html`<button @click=${rest({ b: 5 })}>${a()}</button>`;
});
```

```text
src/main.ts:7:32 - error THANE419: `rest` is a computed and cannot be written.
  fix: Write the signal it reads (`pair`) instead.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane419
```
