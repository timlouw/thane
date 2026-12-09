<div align="center">

<img src="docs/assets/thane-logo.png" alt="Thane logo" width="80" />

# Thane

### The compile-time component framework

**Zero virtual DOM · Zero runtime diffing · Surgical DOM updates**

[![package version](https://img.shields.io/npm/v/thane?style=flat-square&color=cb3837&label=package)](https://www.npmjs.com/package/thane)
[![license](https://img.shields.io/github/license/timlouw/thane?style=flat-square&color=blue)](https://github.com/timlouw/thane/blob/master/LICENSE)
[![bundle size](https://img.shields.io/badge/counter_app-~1KB_gzip-brightgreen?style=flat-square)](https://github.com/timlouw/thane)
[![TypeScript](https://img.shields.io/badge/TypeScript-first-3178c6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![CI](https://img.shields.io/github/actions/workflow/status/timlouw/thane/ci.yml?style=flat-square&label=tests)](https://github.com/timlouw/thane/actions)

<br />

Thane compiles your declarative components into **optimized vanilla JavaScript** at build time —<br/>
template cloning, direct DOM navigation, and fine-grained signal subscriptions —<br/>
so the browser does the **absolute minimum work** at runtime.

<br />

[Quick Start](#-quick-start) · [Developer Docs](docs/README.md) · [Contributing](docs/contributing/README.md)

</div>

<br />

---

<br />

## ✨ What makes Thane different?

<table>
<tr>
<td width="50%">

#### 💻 What you write

```typescript
export const Counter = defineComponent(() => {
  const count = signal(0);
  return html`
    <button @click=${count(count() + 1)}>
      Clicks: ${count()}
    </button>
  `;
});
```

</td>
<td width="50%">

#### ⚙️ What the compiler generates

```javascript
// Static template (parsed once, cloned per instance)
const __tpl = __T(`<button>Clicks: <!---->0<!----></button>`);

// _ns: the clone's elements, in document order
__b: (_ctx, _ns) => {
  // A compile-time path to the text node, no search
  const _b0 = _ns[0].lastChild.previousSibling;
  _b0.data = count() ?? '';

  // Direct DOM binding: subscribe, skipping the first call
  _subs.push(count.subscribe(v => { _b0.data = v ?? ''; }, true));
  _ns[0].addEventListener('click', () => { count(count() + 1); });
}
```

</td>
</tr>
</table>

> **No virtual DOM.** No runtime template compiler. No reconciliation algorithm.<br/>
> The compiler traces every binding at build time and generates the exact DOM operations needed — nothing more.

<br />

## 🧬 Features

<table>
<tr>
<td width="33%" valign="top">

### 🔬 Compile-Time Optimized
HTML templates become static `<template>` elements with direct DOM path navigation. Zero runtime parsing.

</td>
<td width="33%" valign="top">

### ⚡ Fine-Grained Reactivity
Signal subscriptions at individual binding level. Only the exact text node, attribute, or style that changed gets updated.
Data that is loaded is a signal too: `computed(async …)` drops an answer that arrives late and has `loading()` and
`error()`, and `action()` saves a change.

</td>
<td width="33%" valign="top">

### 🪶 A Small Runtime
Most logic runs at compile time, and an app bundles only the runtime it uses: a counter is about 1 KB gzipped, an app
with a keyed list, a computed and a conditional under 4 KB.

</td>
</tr>
<tr>
<td width="33%" valign="top">

### 🌐 Light DOM
No Shadow DOM. Components render as regular DOM elements with auto-scoped CSS via CSS Nesting.

</td>
<td width="33%" valign="top">

### 📦 Built-in Directives
`when()` with an else branch, a narrowing form and the three states of data that loads, and `repeat()` with keyed
reconciliation and an empty state, nested at any depth. One conditional and one list: anything else is a build error
that prints the line to write.

</td>
<td width="33%" valign="top">

### 🛡️ TypeScript-First
Typed templates, handlers and refs in the editor, type-safe routing, and lint rules and build errors that catch
silent failures.

</td>
</tr>
</table>

<br />

## 📦 Quick Start

```bash
bunx thane init my-app
cd my-app && bun install && bun run dev
```

The package ships a guide for coding agents, `AGENTS.md` (the same text as `llms.txt`), and `thane init` puts it at
the root of the project: every form the compiler accepts and every diagnostic with its fix, in under 2,000 words.

Or in a project of your own, `bun add thane`, and:

```typescript
import { defineComponent, signal, mount, html } from 'thane';

export const MyCounter = defineComponent(() => {
  const count = signal(0);
  return html`<button @click=${count(count() + 1)}>Count: ${count()}</button>`;
});

mount(MyCounter);
```

The compiler auto-derives the selector from the export name (`MyCounter` → `my-counter`), compiles the template to optimized DOM operations, and scopes CSS — all at build time.

**→ [Full Getting Started Guide](docs/getting-started.md)**

<br />

## 🌍 Browser Support

| Chrome | Firefox | Safari | Edge |
|:------:|:-------:|:------:|:----:|
| 120+   | 117+    | 17.2+  | 120+ |

<br />

## 📖 Learn More

<table>
<tr>
<td width="33%" align="center">

### [Developer Docs](docs/README.md)

Complete framework reference — signals, components, templates, directives, routing, styling, CLI, and more.

</td>
<td width="33%" align="center">

### [Contributing](docs/contributing/README.md)

Set up the dev environment, run tests, understand the architecture, and submit PRs.

</td>
<td width="33%" align="center">

### [License](LICENSE)

MIT © Tim Louw

</td>
</tr>
</table>

<br />

<div align="center">

**Built with ❤️ and compiled at light speed.**

</div>
