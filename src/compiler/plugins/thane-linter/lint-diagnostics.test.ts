/**
 * Lint rule diagnostics, pinned in full: severity, code, what is wrong, what to write instead, the link to
 * the code's entry in the docs, and location (file, line, column).
 *
 * lint-rules.test.ts pins codes and counts. These tests pin everything else a user sees, plus the
 * shapes each rule accepts or skips: which calls count as defineComponent, which tags count as html/css,
 * and how THANE411 keys mount targets. THANE401 (component-property-order) and THANE402
 * (lifecycle-arrow-function) are retired: the compiler reads properties in any order and hooks in any form.
 * THANE406 (no-element-id) is retired: compiled code no longer uses ids. THANE407 (single-component-per-file)
 * is retired: each component of a file is compiled on its own. THANE410 (no-cross-file-html-template) is
 * retired: a template can use a fragment another module exports.
 */

import { describe, expect, test } from 'bun:test';
import { parse } from '../../typescript.js';
import { ErrorCode, docsFor } from '../../errors.js';
import type { Diagnostic } from '../../types.js';
import type { LintRule } from './rules/lint-utils.js';
import { noDefaultExportComponent } from './rules/no-default-export-component.js';
import { requireConstTaggedTemplates } from './rules/require-const-tagged-templates.js';
import { noNestedHtmlTags } from './rules/no-nested-html-tags.js';
import { noConditionalTemplateInit } from './rules/no-conditional-template-init.js';
import { componentConstDeclaration } from './rules/component-const-declaration.js';
import { noAliasedComponentExport } from './rules/no-aliased-component-export.js';
import { duplicateMountTarget } from './rules/duplicate-mount-target.js';
import { singleReturnObject } from './rules/single-return-object.js';
import { noAliasedThaneImport } from './rules/no-aliased-thane-import.js';

/** The path passed to the rule. The source is parsed as 'parsed.ts', so the reported file must come from here. */
const FILE = 'C:/app/src/widget.ts';

const run = (rule: LintRule, src: string[]): Diagnostic[] => rule.check(parse('parsed.ts', src.join('\n')), FILE);

/** A diagnostic at the first occurrence of `needle` on 1-based line `line` of `src`. */
const diag =
  (severity: 'error' | 'warning', code: string) =>
  (src: string[], line: number, needle: string, [message, fix]: readonly [string, string]): Diagnostic => {
    const column = src[line - 1]!.indexOf(needle) + 1;
    if (column === 0) throw new Error(`'${needle}' is not on line ${line}`);
    return { severity, code, message, fix, docs: docsFor(code), location: { file: FILE, line, column } };
  };

// ============================================================================
// THANE400: no-default-export-component
// ============================================================================

describe('THANE400 diagnostics', () => {
  const error = diag('error', ErrorCode.NO_DEFAULT_EXPORT_COMPONENT);
  const MESSAGE = [
    'This component is the default export of its module, so it has no name to take its selector from.',
    'Declare it under a name: `export const MyComponent = defineComponent(…)`.',
  ] as const;

  test('reports at the export statement, after its doc comment', () => {
    const src = [
      "import { defineComponent } from 'thane';",
      '',
      '/** The app. */',
      '  export default defineComponent(() => ({ template: html`<div/>` }));',
    ];
    expect(run(noDefaultExportComponent, src)).toStrictEqual([error(src, 4, 'export default', MESSAGE)]);
  });

  test('ignores a member callee, a parenthesised call and export =', () => {
    expect(run(noDefaultExportComponent, ['export default lib.defineComponent(() => ({}));'])).toStrictEqual([]);
    expect(run(noDefaultExportComponent, ['export default (defineComponent(() => ({})));'])).toStrictEqual([]);
    expect(run(noDefaultExportComponent, ['export = defineComponent(() => ({}));'])).toStrictEqual([]);
  });
});

// ============================================================================
// THANE403: require-const-tagged-templates
// ============================================================================

describe('THANE403 diagnostics', () => {
  const error = diag('error', ErrorCode.REQUIRE_CONST_TAGGED_TEMPLATES);
  const message = (name: string, template: string, keyword: string) =>
    [
      `\`${name}\` holds ${template} template and is declared with \`${keyword}\`, so the compiler cannot read it at build time.`,
      'Declare it with `const`.',
    ] as const;

  test('reports each html or css declarator of a let, var or using statement', () => {
    const src = [
      'let header = html`<h1/>`, count = 1, footer = css`x`;',
      'function f() {',
      '  var inner = html`<p/>`;',
      '}',
      'using res = html`<i/>`;',
      'await using res2 = html`<i/>`;',
      'const ok = html`<b/>`;',
    ];
    expect(run(requireConstTaggedTemplates, src)).toStrictEqual([
      error(src, 1, 'header', message('header', 'an `html`', 'let')),
      error(src, 1, 'footer', message('footer', 'a `css`', 'let')),
      error(src, 3, 'inner', message('inner', 'an `html`', 'var')),
      error(src, 5, 'res', message('res', 'an `html`', 'using')),
    ]);
  });

  const misplaced = (template: string) =>
    [
      `The template \`${template}\` stands where the compiler does not compile it, and a template is no value when the code runs.`,
      'Make it a fragment, `const name = html`…``, placed in a template as `${name}`; markup that takes values is a component.',
    ] as const;

  test('reports an html template that stands where the compiler does not compile it', () => {
    const src = [
      'const badge = (label: string) => html`<b>${label}</b>`;',
      'function row(item: Item) {',
      '  return html`<li>${item.name}</li>`;',
      '}',
      'export const parts = { header: html`<h1>x</h1>`, list: [html`<p>a</p>`] };',
      'show(html`<i>x</i>`);',
      'export default html`<u>x</u>`;',
      'class Holder { static view = html`<s>x</s>`; }',
      'let late; late = html`<em>x</em>`;',
      'export const App = defineComponent(() => {',
      '  const part = () => html`<q>x</q>`;',
      '  onMount(() => { return html`<a>x</a>`; });',
      '  return open() ? html`<p>a</p>` : html`<p>b</p>`;',
      '});',
      'const wrapped = logged(() => ({ template: html`<p>w</p>` }));',
    ];
    const at = (line: number, template: string) => error(src, line, template, misplaced(template));
    expect(run(requireConstTaggedTemplates, src)).toStrictEqual([
      at(1, 'html`<b>${label}</b>`'),
      at(3, 'html`<li>${item.name}</li>`'),
      at(5, 'html`<h1>x</h1>`'),
      at(5, 'html`<p>a</p>`'),
      at(6, 'html`<i>x</i>`'),
      at(7, 'html`<u>x</u>`'),
      at(8, 'html`<s>x</s>`'),
      at(9, 'html`<em>x</em>`'),
      at(11, 'html`<q>x</q>`'),
      at(12, 'html`<a>x</a>`'),
      at(13, 'html`<p>a</p>`'),
      at(13, 'html`<p>b</p>`'),
      at(15, 'html`<p>w</p>`'),
    ]);
  });

  test("accepts a component's template, a fragment, a statement, and what another rule reports", () => {
    const src = [
      'const spinner = html`<i></i>`;',
      'export const Badge = html`<b>${theme()}</b>`;',
      'export const A = defineComponent(() => html`<p>a</p>`);',
      'export const B = defineComponent(() => ({ template: html`<p>b</p>` }));',
      'export const C = defineComponent(function () {',
      '  const empty = html`<li>None</li>`;',
      '  if (late()) return { template: (html`<p>late</p>`) };',
      '  return { template: html`<ul>${repeat(items(), (item) => html`<li>${item}</li>`, { empty })}</ul>` };',
      '});',
      "export const P = definePage('/users/:id', ({ route }) => html`<p>${route.params.id}</p>`);",
      'export const D = defineComponent(() => { return html`<p>d</p>` as Fragment; });',
      // A statement, and a setup's return as the docs show it: nothing reads the value
      'html`<p>shown in the docs</p>`;',
      'return html`<p>shown in the docs</p>`;',
      // Inside a template: THANE404's
      'const view = html`<p>${format(html`<b>x</b>`)}</p>`;',
      // One of two templates: THANE405's
      'const panel = admin ? html`<p>a</p>` : (html`<p>b</p>`);',
      'const extra = show && html`<p>c</p>`;',
    ];
    expect(run(requireConstTaggedTemplates, src)).toStrictEqual([]);
  });

  test('ignores other tags, member tags, untagged and wrapped templates', () => {
    const src = [
      'let a = sql`x`;',
      'let b = lib.html`<b/>`;',
      'let c = `<c/>`;',
      'let d = (html`<d/>`);',
      'let e = wrap(css`x`);',
      'for (let f = html`<f/>`; ; ) {}',
    ];
    expect(run(requireConstTaggedTemplates, src)).toStrictEqual([]);
  });
});

// ============================================================================
// THANE404: no-nested-html-tags
// ============================================================================

describe('THANE404 diagnostics', () => {
  const error = diag('error', ErrorCode.NO_NESTED_HTML_TAGS);
  const message = (template: string) =>
    [
      `The template \`${template}\` is inside another one in a place where it is a plain value and is not compiled.`,
      'Make it the whole `${…}`, an argument of `when()` or `repeat()`, or a prop of a child component.',
    ] as const;

  test("reports a nested html template at its tag unless it is the whole ${} or in a directive call; control flow in content is the compiler's to report", () => {
    const src = [
      'const t = html`<div>${html`<p>${html`<i/>`}</p>`}</div>`;',
      'const u = html`${when(x(), html`<b/>`)}${when(x(), html`<c/>`, html`<d/>`)}`;',
      'const v = html`${fmt(html`<e/>`)}`;',
      'const w = html`${repeat(xs, (i) => html`${html`<s/>`}`)}`;',
      'const m = html`${lib.html`<q/>`}${lib.when(x(), html`<r/>`)}`;',
      "const y = html`${on() ? html`<y/>` : ''}${xs.map((i) => html`<z/>`)}${on() && html`<a/>`}`;",
      'const k = html`${fmt(html`${html`<k/>`}`)}`;',
      "const g = html`<p title=${on() ? html`<g/>` : ''}>${on() ? a : b ? html`<h/>` : null}</p>`;",
      'const f = html`${on() ? fmt(html`<f/>`) : html`<f2/>`}${xs.map((i) => { return html`<f3/>`; })}`;',
      'const n = html`<p title=${html`<n>${fmt(html`<n2/>`)}</n>`}>x</p>`;',
    ];
    expect(run(noNestedHtmlTags, src)).toStrictEqual([
      error(src, 3, 'html`<e/>', message('html`<e/>`')),
      error(src, 5, 'html`<r/>', message('html`<r/>`')),
      error(src, 7, 'html`${html', message('html`${html`<k/>`}`')),
      // In a tag, a ternary of templates is a plain value
      error(src, 8, 'html`<g/>', message('html`<g/>`')),
      // A template inside a branch's call, and a .map() row with a block body, are plain values
      error(src, 9, 'html`<f/>', message('html`<f/>`')),
      error(src, 9, 'html`<f3/>', message('html`<f3/>`')),
      // The whole ${} of a tag is the value of an attribute, and what is inside it is read as before
      error(src, 10, 'html`<n>', [
        'The template `html`<n>${fmt(html`<n2/>`)}</n>`` is written as a value in a tag, where it is not compiled: an attribute takes text.',
        'Write the text as the value, `title=${label()}`, and markup in the content of the element.',
      ]),
      error(src, 10, 'html`<n2/>', message('html`<n2/>`')),
    ]);
  });
});

// ============================================================================
// THANE405: no-conditional-template-init
// ============================================================================

describe('THANE405 diagnostics', () => {
  const error = diag('error', ErrorCode.NO_CONDITIONAL_TEMPLATE_INIT);
  const ternary = (name: string) =>
    [
      `\`${name}\` is one of two templates, chosen by a ternary when the code runs, and the compiler reads templates at build time.`,
      'Choose in the template that uses it: `${when(condition, html`…`, html`…`)}`.',
    ] as const;
  const logical = (name: string, operator: string) =>
    [
      `\`${name}\` is a template or not, decided by \`${operator}\` when the code runs, and the compiler reads templates at build time.`,
      'Decide in the template that uses it: `${when(condition, html`…`)}`.',
    ] as const;
  // A stylesheet has no `when()`: its fix is one stylesheet and a class
  const stylesheet = (name: string) =>
    [
      ternary(name)[0],
      'Write one stylesheet with both sets of rules, and choose on the element: `class:name=${condition}`.',
    ] as const;

  test('reports ternaries and logical expressions whose operands contain html or css', () => {
    const src = [
      'const a = on ? html`<a/>` : null;',
      'const b = on ? null : wrap(css`x`);',
      'const c = html`<c/>` ? 1 : 2;',
      'let d = x ?? html`<d/>`;',
      'var e = x || lib.html`<e/>`;',
      'function f() { const g = y && html`<g/>`; }',
      'const h = cond ? sql`x` : [html`<h/>`];',
      'const i = a + html`<i/>`;',
      'const j = (on ? html`<j/>` : null);',
    ];
    expect(run(noConditionalTemplateInit, src)).toStrictEqual([
      error(src, 1, 'a =', ternary('a')),
      error(src, 2, 'b =', stylesheet('b')),
      error(src, 4, 'd =', logical('d', '??')),
      error(src, 6, 'g =', logical('g', '&&')),
      error(src, 7, 'h =', ternary('h')),
    ]);
  });
});

// ============================================================================
// THANE408: component-const-declaration
// ============================================================================

describe('THANE408 diagnostics', () => {
  const error = diag('error', ErrorCode.COMPONENT_CONST_DECLARATION);
  const message = (name: string, keyword: string) =>
    [
      `The component \`${name}\` is declared with \`${keyword}\`, so it could be reassigned after the compiler has read it.`,
      'Declare it with `const`.',
    ] as const;

  test('reports each defineComponent declarator of a let, var or using statement', () => {
    const src = [
      'export let A = defineComponent(() => ({ template: html`<a/>` })), n = 1;',
      'function f() {',
      '  var B = defineComponent(() => ({}));',
      '}',
      'using C = defineComponent(() => ({}));',
      'await using C2 = defineComponent(() => ({}));',
      'const D = defineComponent(() => ({}));',
      'let E = lib.defineComponent(() => ({}));',
      'let F = (defineComponent(() => ({})));',
    ];
    expect(run(componentConstDeclaration, src)).toStrictEqual([
      error(src, 1, 'A =', message('A', 'let')),
      error(src, 3, 'B =', message('B', 'var')),
      error(src, 5, 'C =', message('C', 'using')),
      // In parentheses the call is not the declaration's value as the compiler reads it
      error(src, 9, 'defineComponent', uncompiled('component', 'defineComponent', 'MyComponent')),
    ]);
  });

  const uncompiled = (kind: string, fn: string, example: string) =>
    [
      `\`${fn}()\` is called where the compiler does not compile it, and it throws when it runs: a ${kind} is the whole value of a \`const\`.`,
      `Declare it on its own, \`const ${example} = ${fn}(…)\`, and use \`${example}\` here.`,
    ] as const;

  test('reports a definition that is not the whole value of a declaration', () => {
    const src = [
      'const withLogging = (setup: Setup) => defineComponent(setup);',
      'export const pages = { Home: defineComponent(() => ({ template: html`<a/>` })) };',
      'export const make = () => defineComponent(() => ({}));',
      'export const P = flag ? defineComponent(() => ({})) : null;',
      'export const Q = id(defineComponent(() => ({})));',
      'export class Holder { static P = defineComponent(() => ({})); }',
      'export const R = defineComponent(() => ({})) as Component;',
      'mount(defineComponent(() => ({})));',
      "export const routes = [definePage('/users/:id', () => html`<a/>`)];",
      'for (const S = defineComponent(() => ({})); ; ) {}',
      'const { T } = defineComponent(() => ({}));',
    ];
    const component = uncompiled('component', 'defineComponent', 'MyComponent');
    expect(run(componentConstDeclaration, src)).toStrictEqual([
      ...[1, 2, 3, 4, 5, 6, 7, 8].map((line) => error(src, line, 'defineComponent', component)),
      error(src, 9, 'definePage', uncompiled('page', 'definePage', 'UserPage')),
      error(src, 10, 'defineComponent', component),
      error(src, 11, 'defineComponent', component),
    ]);
  });

  test('accepts a declared component at any depth, and leaves a default export to THANE400', () => {
    const src = [
      'export const App = defineComponent(() => {',
      '  const Inner = defineComponent(() => ({}));',
      '  return html`<p>${Inner({})}</p>`;',
      '});',
      "const UserPage = definePage('/users/:id', () => html`<a/>`);",
      'export default defineComponent(() => ({}));',
      'const other = lib.defineComponent(() => ({}));',
    ];
    expect(run(componentConstDeclaration, src)).toStrictEqual([]);
  });
});

// ============================================================================
// THANE409: no-aliased-component-export
// ============================================================================

describe('THANE409 diagnostics', () => {
  const error = diag('error', ErrorCode.NO_ALIASED_COMPONENT_EXPORT);
  const aliased = (local: string, exported: string) =>
    [
      `The component \`${local}\` is exported as \`${exported}\`, and its selector comes from the name it is declared under.`,
      `Declare and export it under one name: \`export const ${exported} = defineComponent(…)\`.`,
    ] as const;
  const deferred = (name: string) =>
    [
      `The component \`${name}\` is exported in an \`export { … }\` of its own, where the compiler does not find it.`,
      `Export it where it is declared: \`export const ${name} = defineComponent(…)\`.`,
    ] as const;

  test('reports a selector written in the call, and says which name would keep it', () => {
    const takesNone = (name: string, derived: string): string =>
      `\`defineComponent\` takes no selector: the selector of \`${name}\` is \`${derived}\`, derived from its name.`;
    const src = [
      "export const MyButton = defineComponent('custom-button', () => ({ template: html`<a/>` }));",
      "const Card = defineComponent<{ n: number }>('card', () => ({}));",
      'export const Old = defineComponent(`x-1`, () => ({}));',
      "export const UserPage = definePage('/users/:id', () => html`<a/>`);",
      'export const Plain = defineComponent(() => ({}));',
    ];
    expect(run(noAliasedComponentExport, src)).toStrictEqual([
      error(src, 1, "'custom-button'", [
        takesNone('MyButton', 'my-button'),
        "Take `'custom-button'` out, and to keep that selector declare the component as `CustomButton`.",
      ]),
      error(src, 2, "'card'", [takesNone('Card', 'card'), "Take `'card'` out: the name gives the same selector."]),
      error(src, 3, '`x-1`', [
        takesNone('Old', 'old'),
        "Take `'x-1'` out, and give the component the name its selector should come from.",
      ]),
    ]);
  });

  test('reports aliased and deferred exports of local components; a re-export is fine', () => {
    const src = [
      'const Inner = defineComponent(() => ({ template: html`<a/>` }));',
      'const Plain = defineComponent(() => ({ template: html`<b/>` }));',
      'function f() { const Deep = defineComponent(() => ({})); }',
      'const Lib = lib.defineComponent(() => ({}));',
      'const Wrapped = (defineComponent(() => ({})));',
      'const helper = 1;',
      'export { Inner as Outer, Plain, helper as Helper, Deep, Lib as Lib2, Wrapped as W };',
      "export { Card, util, type Model } from './card.js';",
      "export {   x as Button } from './button.js';",
      "export type { Shape } from './shape.js';",
    ];
    expect(run(noAliasedComponentExport, src)).toStrictEqual([
      error(src, 7, 'Inner as', aliased('Inner', 'Outer')),
      error(src, 7, 'Plain', deferred('Plain')),
      error(src, 7, 'Deep', deferred('Deep')),
    ]);
  });
});

// ============================================================================
// THANE411: duplicate-mount-target
// ============================================================================

describe('THANE411 diagnostics', () => {
  const warning = diag('warning', ErrorCode.DUPLICATE_MOUNT_TARGET);
  const message = (target: string, previousLine: number) =>
    [
      `This \`mount()\` has the target of the one on line ${previousLine}, \`${target}\`, so both components are appended to it.`,
      'Give each `mount()` a `target` element of its own.',
    ] as const;
  const BODY = 'document.body';

  test('keys every way of writing a target, and names the first mount of each target', () => {
    const src = [
      'mount(App);',
      '  mount(Other);',
      'mount(App, { target });',
      "mount(App, { 'target': el });",
      'mount(...args);',
      'mount(App, options);',
      'mount(B, { target: el });',
      "mount(App, { target: document.getElementById('app') });",
      'mount(App, { target: document.body });',
      "mount(App, { target: document.getElementById('app') });",
      'mount(App, { target: els[0] });',
      'mount(App, { target: els[0] });',
      'mount(App, { target: (el as HTMLElement)! });',
      'mount(App, { target: target });',
      'lib.mount(App);',
      'mount(Routes, { scrollRestoration: false });',
    ];
    // A spread and an options variable are not compared: their target is unknown. The shorthand `{ target }`
    // and a string key are the variables they name; no options, or options without a target, is document.body.
    expect(run(duplicateMountTarget, src)).toStrictEqual([
      warning(src, 2, 'mount', message(BODY, 1)),
      warning(src, 7, 'mount', message('el', 4)),
      warning(src, 9, 'mount', message(BODY, 1)),
      warning(src, 10, 'mount', message("document.getElementById('app')", 8)),
      warning(src, 12, 'mount', message('els[0]', 11)),
      warning(src, 13, 'mount', message('el', 4)),
      warning(src, 14, 'mount', message('target', 3)),
      warning(src, 16, 'mount', message(BODY, 1)),
    ]);
  });

  test('tracks each function scope on its own', () => {
    const src = [
      'mount(App, { target: el });',
      'const f = () => {',
      '  mount(App, { target: el });',
      '  const g = function () { mount(App, { target: el }); };',
      '  mount(Other, { target: el });',
      '};',
      'mount(Other, { target: el });',
    ];
    expect(run(duplicateMountTarget, src)).toStrictEqual([
      warning(src, 5, 'mount', message('el', 3)),
      warning(src, 7, 'mount', message('el', 1)),
    ]);
  });
});

// ============================================================================
// THANE412: single-return-object
// ============================================================================

describe('THANE412 diagnostics', () => {
  const error = diag('error', ErrorCode.SINGLE_RETURN_OBJECT);
  const MESSAGE = [
    'This `return` is not the last of its setup, and a component has one template, built from the last, so this one is never shown.',
    'Return once, and choose in the template: `${when(condition, html`…`, html`…`)}`.',
  ] as const;

  test('a template returned alone counts as a return, before an object or another template', () => {
    const src = [
      'export const A = defineComponent(() => {',
      '  if (loading()) return html`<p>Loading</p>`;',
      '  if (failed()) return (html`<p>Failed</p>`);',
      '  return { template: html`<p>a</p>`, styles };',
      '});',
      'export const B = defineComponent(() => {',
      '  if (x) return { template: html`<p>b</p>` };',
      '  return html`<p>c</p>`;',
      '});',
      'export const C = defineComponent(() => {',
      '  const label = () => html`<i>nested</i>`;',
      '  return html`<p>${label}</p>`;',
      '});',
    ];
    expect(run(singleReturnObject, src)).toStrictEqual([
      error(src, 2, 'return', MESSAGE),
      error(src, 3, 'return', MESSAGE),
      error(src, 7, 'return', MESSAGE),
    ]);
  });

  test('reports every return object but the last, at any depth, at its return', () => {
    const src = [
      'export const App = defineComponent(() => {',
      '  if (flag) {',
      '    return { template: html`<p>a</p>` };',
      '  }',
      '  for (const x of xs) { if (x) return { template: html`<p>b</p>` }; }',
      '  return { template: html`<p>c</p>` };',
      '});',
    ];
    expect(run(singleReturnObject, src)).toStrictEqual([
      error(src, 3, 'return', MESSAGE),
      error(src, 5, 'return', MESSAGE),
    ]);
  });

  test('the setup after a selector counts; each component on its own', () => {
    const src = [
      'export const A = defineComponent(function () {',
      '  if (flag) return { template: html`<p>a</p>` };',
      '  return { template: html`<p>b</p>` };',
      '});',
      'export const B = defineComponent(() => ({ template: html`<p>b</p>` }));',
    ];
    expect(run(singleReturnObject, src)).toStrictEqual([error(src, 2, 'return', MESSAGE)]);
  });

  test('accepts one return object, a concise body, returns inside nested functions, and other returns', () => {
    const src = [
      'export const A = defineComponent(() => {',
      '  const helper = () => { return { a: 1 }; };',
      '  function decl() { return { b: 2 }; }',
      '  const obj = { method() { return { c: 3 }; } };',
      '  if (flag) return;',
      '  return { template: html`<p>a</p>` };',
      '});',
      'export const B = defineComponent(() => (({ template: html`<p>b</p>` })));',
      'const notAComponent = () => { if (flag) return { a: 1 }; return { b: 2 }; };',
    ];
    expect(run(singleReturnObject, src)).toStrictEqual([]);
  });
});

// ============================================================================
// THANE413: no-aliased-thane-import
// ============================================================================

describe('THANE413 diagnostics', () => {
  const error = diag('error', ErrorCode.NO_ALIASED_THANE_IMPORT);
  const aliased = (name: string, alias: string) =>
    [
      `\`${name}\` is imported as \`${alias}\`, and the compiler finds it only under its own name.`,
      `Import it as \`${name}\`: \`import { ${name} } from 'thane'\`.`,
    ] as const;

  test('reports a marker or defineComponent imported under another name, at the specifier', () => {
    const src = [
      "import { html as h, repeat, defineComponent as dc, signal as s } from 'thane';",
      "import { css as style } from 'thane';",
    ];
    expect(run(noAliasedThaneImport, src)).toStrictEqual([
      error(src, 1, 'html as h', aliased('html', 'h')),
      error(src, 1, 'defineComponent as dc', aliased('defineComponent', 'dc')),
      error(src, 2, 'css as style', aliased('css', 'style')),
    ]);
  });

  test("reports a marker read through a namespace import of 'thane'", () => {
    const src = [
      "import * as thane from 'thane';",
      'export const App = thane.defineComponent(() => ({',
      '  template: thane.html`<ul>${thane.repeat(items(), row)}</ul>`,',
      '}));',
      'const count = thane.signal(0);',
    ];
    const message = (text: string, name: string) =>
      [
        `\`${text}\` reads \`${name}\` through a namespace import, and the compiler finds it only under its own name.`,
        `Import it by name: \`import { ${name} } from 'thane'\`.`,
      ] as const;
    expect(run(noAliasedThaneImport, src)).toStrictEqual([
      error(src, 2, 'thane.defineComponent', message('thane.defineComponent', 'defineComponent')),
      error(src, 3, 'thane.html', message('thane.html', 'html')),
      error(src, 3, 'thane.repeat', message('thane.repeat', 'repeat')),
    ]);
  });

  test("reports defineRoutes of 'thane/router' under another name and through a namespace", () => {
    const src = [
      "import { defineRoutes as routes, navigate as go } from 'thane/router';",
      "import * as router from 'thane/router';",
      'export default router.defineRoutes({});',
      'router.navigate("/");',
    ];
    expect(run(noAliasedThaneImport, src)).toStrictEqual([
      error(src, 1, 'defineRoutes as routes', [
        '`defineRoutes` is imported as `routes`, and the compiler finds it only under its own name.',
        "Import it as `defineRoutes`: `import { defineRoutes } from 'thane/router'`.",
      ]),
      error(src, 3, 'router.defineRoutes', [
        '`router.defineRoutes` reads `defineRoutes` through a namespace import, and the compiler finds it only under its own name.',
        "Import it by name: `import { defineRoutes } from 'thane/router'`.",
      ]),
    ]);
  });

  test('accepts the markers under their own names, other aliases, type imports and other modules', () => {
    const src = [
      "import { defineComponent, html, css, when, repeat, signal as s } from 'thane';",
      "import { type Signal as S } from 'thane';",
      "import type { MountHandle as H } from 'thane';",
      "import { html as litHtml } from 'lit';",
      "import * as other from 'other';",
      'other.html`<p></p>`;',
    ];
    expect(run(noAliasedThaneImport, src)).toStrictEqual([]);
  });
});
