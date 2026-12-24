<div align="center">

<img src="docs/assets/thane-logo.png" alt="Thane logo" width="80" />

# Thane

### If it builds, it updates

**The compile-time component framework · Zero virtual DOM · About 1 KB for a counter**

[![package version](https://img.shields.io/npm/v/thane?style=flat-square&color=cb3837&label=package)](https://www.npmjs.com/package/thane)
[![license](https://img.shields.io/github/license/timlouw/thane?style=flat-square&color=blue)](https://github.com/timlouw/thane/blob/master/LICENSE)
[![bundle size](https://img.shields.io/badge/counter_app-~1KB_gzip-brightgreen?style=flat-square)](https://github.com/timlouw/thane)
[![TypeScript](https://img.shields.io/badge/TypeScript-first-3178c6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![CI](https://img.shields.io/github/actions/workflow/status/timlouw/thane/ci.yml?style=flat-square&label=tests)](https://github.com/timlouw/thane/actions)

<br />

A reactive mistake usually builds, runs, and shows a page that is right until the state changes.<br/>
Thane's build **refuses the mistakes it can read**, each with a code and the line to write instead,<br/>
and compiles the rest into **plain DOM code**: template cloning, direct DOM navigation<br/>
and fine-grained signal subscriptions, so the browser does the least work it can.

<br />

[Quick Start](#-quick-start) · [Developer Docs](docs/README.md) · [How Thane Compares](docs/comparison.md) · [Thane for Agents](docs/thane-for-agents.md) · [Contributing](docs/contributing/README.md)

</div>

<br />

---

<br />

## ✅ If it builds, it updates

A value worked out once from a signal shows the right number, and never changes again. In Thane it does not
build:

<!-- fails: THANE417 -->
```typescript
import { defineComponent, signal, html } from 'thane';

export const Counter = defineComponent(() => {
  const count = signal(0);
  const double = count() * 2;
  return html`<p>${count()} doubled is ${double}</p>`;
});
```

```text
src/main.ts:6:42 - error THANE417: `double` was read once from `count()` in setup and will not update.
  fix: Read `count() * 2` in the template, or make `double` a `computed`.
  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane417
```

The same goes for a signal shown without its call, a computed that writes a signal, loaded data with nothing to
show its failure, a save whose failure nothing reads, a signal written after an `await` outside an action, and a
type error of any kind. `thane check` reports all of it in one run and builds nothing: it is the one command a
person or a coding agent runs after every change.

The evidence, and what each piece of it shows:

- **[The rules are numbered, and run](docs/reactivity-rules.md).** 32 rules of what an app has to get right for
  the page to follow its state, each with an example that builds and one the build refuses. The test suite builds
  every example, so the page cannot say what the compiler does not do.
- **[Another checker's list of mistakes](docs/benchmarks/reactivescript-scenarios.md).** ReactiveScript's
  specification has 75 programs about writes and async values that its checker refuses. Written in Thane, the
  build refuses 40, 16 build and are correct, 3 build and misbehave, and 16 need something Thane does not have.
- **[A defect benchmark](docs/benchmarks/defects.md).** A coding agent that had never seen Thane built three
  features from a guide of 1,999 words and `thane check`, on two models. In 30 sessions no hidden test failed:
  the same as in React, which the models know well, though a Thane session wrote about twice as much to get
  there. The suite is too easy to rank the two, and the page says so. A third set, with a model of the size
  between, ran Thane against ReactiveScript alone: 12 and 10 runs of 15 with no defect, with the Thane sessions
  at 57% of the output tokens, and two bugs found in Thane, fixed since. Two more sets ran Thane alone, before
  and after a change the first of them pointed to: 13 and then 15 runs of 15 with no defect. A sixth set is the
  suite made larger, seven features in five frameworks with Angular 22 among them, 105 sessions: React, Solid
  2.0, Angular and Thane are level on six of the seven, a task list with undo is where every framework's runs
  fail the same two tests, and four more bugs were found in Thane, fixed since. A seventh ran the 21 Thane
  sessions again: 16 runs with no defect against 17, and one attribute that built and did nothing, a type error
  since. An eighth and a ninth ran them twice more: 13 runs with no defect while one rule's text said less than
  it meant, and 18 once it said where a save is written, with no failed test outside the task list with undo. The
  eighth also found a list that was updated in the middle of its own update, fixed since. A tenth ran all 105
  sessions of the sixth again, with a newer version of the model: React, Solid 2.0, Angular and Thane finish all 21
  runs each with no failed hidden test, and ReactiveScript 17 of 21, so the suite no longer tells the four apart. A
  Thane session wrote 1.25 times the output of an Angular one and 1.47 times that of a React one to get there.
- **[Thane beside React, Solid 2.0, ReactiveScript, Svelte and TSRX](docs/comparison.md).** The same code in
  each, what a browser downloads, which mistakes each one reports and when, and what the others have that
  Thane does not.

What the build does not promise is written down as well: the 3 programs above, and the rest of
[Known Limitations](docs/known-limitations.md). [Thane for Agents](docs/thane-for-agents.md) is the page for
whoever puts an agent to work on a Thane app.

<br />

## ✨ What the compiler does with what builds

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
// Static template (parsed once, cloned per instance), first value included
const __tpl = __T(`<button> Clicks: <!---->0<!----></button>`);

// _ns: the clone's elements, in document order
__b: (_ctx, _ns) => {
  // A compile-time path to the text node, no search
  const _b0 = _ns[0].lastChild.previousSibling;

  // Direct DOM binding: subscribe, skipping the first call
  _subs.push(count.subscribe(v => { _b0.data = v ?? ''; }, true));
  _ns[0].addEventListener('click', () => { count(count() + 1); });
}
```

</td>
</tr>
</table>

> **No virtual DOM.** No runtime template compiler. No tree to diff: only a keyed list compares anything, its keys.<br/>
> The compiler traces every binding at build time and generates the exact DOM operations needed — nothing more.

<br />

## 🧬 Features

<table>
<tr>
<td width="33%" valign="top">

### 🔬 Compile-Time Optimized
HTML templates become static `<template>` elements with direct DOM path navigation. The browser parses each once, and Thane parses nothing at runtime.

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
No Shadow DOM. Components render as regular DOM elements, and each component's CSS is scoped to it by its class.

</td>
<td width="33%" valign="top">

### 📦 Built-in Directives
`when()` with an else branch, a narrowing form and the three states of data that loads, and `repeat()` with keyed
reconciliation and an empty state, nested at any depth. One conditional and one list: anything else is a build error
that prints the line to write.

</td>
<td width="33%" valign="top">

### 🛡️ TypeScript-First
Plain `.ts` files: no new language and no JSX. Typed templates, handlers and refs in the editor, type-safe routing,
and a type error stops the build.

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

The compiler derives the selector from the export name (`MyCounter` → `my-counter`) and compiles the template to DOM operations at build time. A component's CSS is scoped to it when the component is first used.

For a site, `thane build --prod --prerender` writes each page with the content the app shows on it: the browser
paints the page from its one file, and the app takes it over when its script has arrived. An app built without
the option pays nothing for it. See [Prerendering](docs/cli.md#prerendering).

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
