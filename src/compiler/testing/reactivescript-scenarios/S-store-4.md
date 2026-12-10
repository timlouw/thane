# S-store-4: a source with a standing question: derived until written

The programs that ReactiveScript's scenario [S-store-4](https://github.com/solidjs/reactivescript/blob/bbe2a189aff1a36589d45a4d5b49c00e25757e6a/scenarios/S-store-4.md) refuses, written in Thane. A program's number is its place among the scenario's rejected variants.

## 1. INVALID_REFRESH_TARGET: refused (TS2339)

A plain signal is asked to load again. Only an async computed has `reload()`.

```ts
import { defineComponent, html, signal } from 'thane';

export const App = defineComponent('rs-store-4-1', () => {
  const base = signal(1);
  const again = () => base.reload();
  return html`<p @click=${again}>${base()}</p>`;
});
```

```text
src/main.ts:5:28 - error TS2339: Property 'reload' does not exist on type 'Signal<number>'.
```
