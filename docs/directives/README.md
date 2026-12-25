# Directives

Directives extend Thane's template syntax with conditional rendering and list rendering. They are imported from `thane` (`import { when, repeat } from 'thane'`) and used inside `html` templates, where the compiler transforms them into optimized DOM operations. The examples leave the imports out.

## Overview

| Directive | Purpose | Syntax |
|:----------|:--------|:-------|
| [`when()`](when.md) | Show a template while a condition is truthy, or one of two | `${when(cond(), thenHtml, elseHtml?)}` |
| [`when()`](when.md#narrowing) | Show a template about a value that may be missing | ``${when(user(), (u) => html`…${u.name}…`)}`` |
| [`when()`](when.md#an-async-computed) | Show what an async computed loaded, and what shows until then and when it fails | ``${when(user, (u) => html`…${u.name}…`, { loading: loadingHtml, failed: failedHtml })}`` |
| [`repeat()`](repeat.md) | Render a list with keyed reconciliation | ``${repeat(items(), (item) => html`…`, { key: 'id', empty: emptyHtml })}`` |

These are the one conditional and the one list. JavaScript's own control flow of templates, a ternary, an `&&` or a `.map()`, is a build error (THANE404) that prints the `when()` or `repeat()` to write ([Coming from React or Lit](../templates.md#coming-from-react-or-lit)).

## How They Work

Unlike frameworks that use a virtual DOM to diff entire trees, Thane directives operate at the DOM level:

- **`when`** keeps its content between invisible comment anchors: two around one branch, three between two branches, and two around each state of an async computed. It creates the content from its markup on show and removes it on hide; a branch may have any number of root nodes, text included. Bindings are initialized on show and disposed on hide, so only the content on screen has live bindings.
- **`repeat`** uses a keyed reconciler that tracks item identity. It adds, removes, reorders, and updates DOM nodes directly — no diffing of the full list.

## Nesting

Directives can be freely nested. Every directive's content is compiled as its own sub-template, so the same rules apply at any depth:

- `when` and `repeat` inside `repeat` rows, including lists nested in rows at any depth
- `when` and `repeat` inside `when` branches
- Event handlers and child components inside any of the above

Bindings inside hidden content are disposed and re-created each time it is shown, so content that is hidden and shown again always reflects the current signal values.

A list moves each row by its one root element, so a row with more than one root element, or none, is a build error (THANE007), and so is a row that is only a `when()`, or that has a directive or text beside its element.

## Detail Pages

- [when — Conditional Rendering](when.md)
- [repeat — List Rendering](repeat.md)

← [Back to Docs](../README.md)
