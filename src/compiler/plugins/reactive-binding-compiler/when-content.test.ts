import { describe, expect, test } from 'bun:test';
import { processTemplate } from './template-processing.js';
import { generateInitBindingsFunction } from './codegen.js';
import { transformDefineComponentSource } from './index.js';
import type { EmitOptions } from './types.js';

type Init = [string, string | number | boolean];
const DEV: EmitOptions = { selector: (name) => name };
const inits = (entries: Init[] = []) => new Map<string, string | number | boolean>(entries);
const process = (template: string, values = inits()) => processTemplate(template, values, { next: 0 });
const generate = (template: string, values = inits()) =>
  generateInitBindingsFunction({
    part: process(template, values),
    emit: DEV,
    mounts: new Map(),
    childHosts: new Set(),
  }).code;

describe('when() content is processed as a sub-template', () => {
  test('event handlers on elements inside a when() block get their own element marks', () => {
    const { conditionals, events, template } = process(
      '${when(show(), html`<div><button @click=${a}>A</button><button @click=${b}>B</button></div>`)}',
      inits([['show', true]]),
    );

    expect(conditionals).toHaveLength(1);
    const cond = conditionals[0]!;
    expect(cond.then.events.map((e) => [e.elementId, e.handlerExpression])).toEqual([
      ['b1', 'a'],
      ['b2', 'b'],
    ]);
    // Bound elements carry a compile-time mark (stripped from the emitted HTML), not an id,
    // and the content is the element as written, without the directive's id
    expect(cond.then.template).toBe(
      '<div><button data-thane-ref="b1">A</button><button data-thane-ref="b2">B</button></div>',
    );
    // Not duplicated at the top level — the conditional's initializer owns them
    expect(events).toHaveLength(0);
    expect(template).toContain('<button data-thane-ref="b1">A</button>');
  });

  test('content following a when() block that contains an event handler is preserved', () => {
    const { template } = process(
      '${when(show(), html`<div><button @click=${a}>A</button></div>`)}<p data-testid="after">AFTER</p>',
      inits([['show', true]]),
    );
    // The content sits between the directive's two anchors (marked while compiling, <!----> once emitted)
    expect(template).toBe(
      '<!--b0(--><div><button data-thane-ref="b1">A</button></div><!--b0)--><p data-testid="after">AFTER</p>',
    );
  });

  test('whenElse inside a when() block is owned by the conditional and adjacent content stays intact', () => {
    const r = process(
      '${when(outerGate(), html`<div>${when(innerGate(), html`<u>a</u>`, html`<u>b</u>`)}</div>`)}<p>AFTER-MARKER</p>',
      inits([
        ['outerGate', true],
        ['innerGate', true],
      ]),
    );

    expect(r.whenElse).toHaveLength(0);
    const cond = r.conditionals[0]!;
    expect(cond.then.whenElse).toHaveLength(1);
    const we = cond.then.whenElse[0]!;
    expect(cond.then.template).toBe(
      `<div><!--${we.then.id}(--><u>a</u><!--${we.then.id}|--><!--${we.then.id})--></div>`,
    );
    expect(r.template).toContain('<p>AFTER-MARKER</p>');
  });

  test('repeat inside a when() block is owned by the conditional and anchored inside its content', () => {
    const r = process(
      '${when(show(), html`<ul>${repeat(items(), (it) => html`<li>${it.name}</li>`)}</ul>`)}<p>AFTER</p>',
      inits([['show', true]]),
    );

    expect(r.repeats).toHaveLength(0);
    const cond = r.conditionals[0]!;
    expect(cond.then.repeats).toHaveLength(1);
    const rep = cond.then.repeats[0]!;
    // The list's anchor is a comment
    expect(cond.then.template).toBe(`<ul><!--${rep.id}.--></ul>`);
    expect(r.template).toBe(`<!--b0(--><ul><!--${rep.id}.--></ul><!--b0)--><p>AFTER</p>`);
  });

  test('bindings inside a nested when() belong to the nested block only', () => {
    const r = process(
      '${when(show(), html`<div>${when(count() > 0, html`<p>inner-${count()}</p>`)}</div>`)}',
      inits([
        ['show', true],
        ['count', 1],
      ]),
    );

    const outer = r.conditionals[0]!;
    expect(outer.then.bindings).toHaveLength(0);
    expect(outer.then.conditionals).toHaveLength(1);
    const inner = outer.then.conditionals[0]!;
    expect(inner.then.bindings).toHaveLength(1);
    expect(outer.then.template).toBe(
      `<div><!--${inner.then.id}(--><p>inner-<!--${inner.then.bindings[0]!.id}-->1<!----></p><!--${inner.then.id})--></div>`,
    );
  });

  test('a when() condition without a known initializer defers rendering to the runtime', () => {
    const r = process('${when(localFlag === "on", html`<div>maybe</div>`)}');
    expect(r.conditionals[0]!.initialValue).toBeUndefined();
    // Nothing between the anchors: the runtime shows the content if the condition holds at mount
    expect(r.template).toBe('<!--b0(--><!--b0)-->');
  });

  test("a user-supplied id on a branch's root element stays on the element; the directive has its own id", () => {
    const r = process(
      '${when(show(), html`<div id="box" class=${cls()}>x</div>`)}',
      inits([
        ['show', true],
        ['cls', 'c'],
      ]),
    );
    expect(r.conditionals[0]!.then.id).toBe('b0');
    expect(r.template).toBe('<!--b0(--><div data-thane-ref="b1" id="box" class="c">x</div><!--b0)-->');
  });
});

describe('generated initializer for when() content', () => {
  test('binds nested events, text and directives inside the conditional initializer', () => {
    const code = generate(
      '${when(show(), html`<div><button @click=${a}>A</button><span>${count()}</span>${when(inner(), html`<u>a</u>`, html`<u>b</u>`)}</div>`)}',
      inits([
        ['show', true],
        ['inner', true],
        ['count', 1],
      ]),
    );

    expect(code).toMatch(/__bindIf\(_ws_b0, _we_b0, show, /);
    // The initializer reaches the button by path from the content's root element
    expect(code).toMatch(
      /\(_c\) => \{\s+const (_b\d+) = _c\.firstElementChild;[\s\S]*\1\.addEventListener\('click', a\)/,
    );
    // The nested when() is bound over anchors the when() content's initializer reached from `_c`
    expect(code).toContain('__bindIfExpr(_ws_b1, _wm_b1, [inner], () => inner()');
    expect(code).toContain('__bindIfExpr(_wm_b1, _we_b1, [inner], () => !(inner())');
    // The text binding writes its text node, reached by path from the button
    expect(code).toMatch(
      /const (_b\d+) = _b\d+\.nextSibling\.firstChild\.nextSibling;[\s\S]*count\.subscribe\(v => \{ \1\.data = v \?\? ''; \}, true\)/,
    );
    // Nothing from inside the block leaks into the top-level initializer
    expect(code.split('__bindIf(_ws_b0')[0]).not.toContain('addEventListener');
  });

  test('imports runtime helpers that are only used inside nested directive content', () => {
    const source = `
import { defineComponent, signal } from 'thane';

export const NestedApp = defineComponent(() => {
  const gate = signal(true);
  const show = signal(true);
  return {
    template: html\`
      \${when(gate(), when(show(), html\`<p>then</p>\`), html\`<p>else</p>\`)}
    \`,
  };
});
`;
    const out = transformDefineComponentSource(source, '/virtual/nested-app.ts');
    expect(out).not.toBeNull();
    const runtimeImport = out!.split('\n').find((line) => line.includes("from 'thane/runtime'"));
    expect(runtimeImport).toBeDefined();
    // The only simple when() lives inside a whenElse branch — it still needs __bindIf
    expect(runtimeImport).toMatch(/\b__bindIf\b/);
    expect(runtimeImport).toMatch(/\b__bindIfExpr\b/);
  });
});
