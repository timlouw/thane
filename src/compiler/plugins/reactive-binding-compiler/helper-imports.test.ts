/**
 * A compiled component imports exactly the runtime helpers its code calls: every
 * helper used in transformDefineComponentSource's output is imported from 'thane/runtime',
 * and nothing else is. Checked before the bundler, which would drop an unused import and hide a
 * missing one until the code runs (a when() that showed child-component rows failed with
 * `__dc is not defined`).
 */
import { describe, expect, test } from 'bun:test';
import { RUNTIME_HELPER } from '../../../contracts/index.js';
import { transformDefineComponentSource } from './index.js';

let fileId = 0;

/** The file's templates can call Card, a component of another file */
const NAMES = { components: new Map([['Card', { selector: 'x-card' }]]), fragments: new Map() };

const compile = (setupBody: string) => {
  const source = `import { defineComponent, signal } from 'thane';
export const App = defineComponent(() => {
  const show = signal(false);
  const items = signal([{ id: 1, n: 'a' }]);
  const n = signal(1);
  ${setupBody}
});
`;
  const out = transformDefineComponentSource(source, `/virtual/helper-imports-${fileId++}.ts`, NAMES);
  if (out === null) throw new Error('not compiled');
  const importLine = out.split('\n').find((line) => line.includes("from 'thane/runtime'")) ?? '';
  const imported = (/\{([^}]*)\}/.exec(importLine)?.[1] ?? '').split(',').map((s) => s.trim());
  const code = out.replace(importLine, '');
  // Called, or referenced as a value (the rows' shared `__nc`)
  const called = Object.values(RUNTIME_HELPER).filter((name) => new RegExp(`\\b${name}\\b`).test(code));
  return { out, imported: [...imported].sort(), called: [...called].sort() };
};

describe('runtime helper imports follow the emitted code', () => {
  test('child-component rows inside a when() import __dc, and __rc for props that read the row', () => {
    for (const [props, helper] of [
      ['{ label: n() }', RUNTIME_HELPER.DESTROY_CHILD],
      ['{ label: i.n }', RUNTIME_HELPER.ROW_CHILD],
    ] as const) {
      const r = compile(
        `return { template: html\`\${when(show(), html\`<div><ul>\${repeat(items(), (i) => Card(${props}))}</ul></div>\`)}\` };`,
      );
      expect(r.called).toContain(helper);
      expect(r.imported).toEqual(r.called);
    }
  });

  test('child-component rows inside a when() branch import __dc, and __rc for props that read the row', () => {
    for (const [props, helper] of [
      ['{ label: n() }', RUNTIME_HELPER.DESTROY_CHILD],
      ['{ label: i.n }', RUNTIME_HELPER.ROW_CHILD],
    ] as const) {
      const r = compile(
        `return { template: html\`<div>\${when(show(), html\`<ul>\${repeat(items(), (i) => Card(${props}))}</ul>\`, html\`<p>none</p>\`)}</div>\` };`,
      );
      expect(r.called).toContain(helper);
      expect(r.imported).toEqual(r.called);
    }
  });

  test("a child in a row's branch whose props read the row follows the row's signal", () => {
    const r = compile(
      'return { template: html`<ul>${repeat(items(), (i) => html`<li>${when(show(), html`${Card({ label: i.n })}`)}</li>`)}</ul>` };',
    );
    expect(r.called).toContain(RUNTIME_HELPER.ROW_CHILD);
    expect(r.called).toContain(RUNTIME_HELPER.SIGNAL);
    expect(r.imported).toEqual(r.called);
    expect(r.out).toMatch(/i\$\.subscribe\(\(\) => _cd\d+\.u\(\{ label: i\.n \}\), true\)/);
  });

  const shapes: Array<[string, string]> = [
    ['no bindings: the registration only', 'return { template: html`<p>a</p>` };'],
    ['a when() over a bare signal read', 'return { template: html`${when(show(), html`<p>a</p>`)}` };'],
    ['a when() over an expression', 'return { template: html`${when(!show(), html`<p>a</p>`)}` };'],
    [
      'a list whose rows are created in batches',
      'return { template: html`<ul>${repeat(items(), (it) => html`<li>${it.n}</li>`)}</ul>` };',
    ],
    ['a when()', 'return { template: html`<div>${when(show(), html`<b>y</b>`, html`<i>n</i>`)}</div>` };'],
    [
      'a list with a row directive (row signals)',
      'return { template: html`<ul>${repeat(items(), (it) => html`<li>${when(it.id > n(), html`<b>${it.n}</b>`)}</li>`)}</ul>` };',
    ],
    [
      'child-component rows at the top level',
      'return { template: html`<ul>${repeat(items(), (i) => Card({ i }))}</ul>` };',
    ],
    ['a top-level child mount', 'return { template: html`<div>${Card({ n: 1 })}</div>` };'],
    [
      'a child mount inside a when()',
      'return { template: html`${when(show(), html`<div>${Card({ n: 1 })}</div>`)}` };',
    ],
    ['styles', 'return { template: html`<p>${n()}</p>`, styles: css`p { color: red; }` };'],
  ];
  for (const [label, body] of shapes) {
    test(label, () => {
      const r = compile(body);
      expect(r.imported).toEqual(r.called);
    });
  }
});
