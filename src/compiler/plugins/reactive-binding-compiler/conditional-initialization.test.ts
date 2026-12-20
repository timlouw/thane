import { describe, expect, test } from 'bun:test';
import {
  processHtmlTemplateWithConditionals,
  processSubTemplateWithNesting,
  safeEvaluateCondition,
} from './template-processing.js';

const process = (template: string, inits = new Map<string, string | number | boolean>()) =>
  processHtmlTemplateWithConditionals(template, inits, 0);

describe('conditional initialization', () => {
  test('unresolved local whenElse expression defers initial branch selection', () => {
    const { processedContent } = process(
      '${when(localMode === "ready", html`<p data-testid="then-branch">then</p>`, html`<p data-testid="else-branch">else</p>`)}',
    );

    expect(processedContent).not.toContain('data-testid="else-branch"');
    expect(processedContent).not.toContain('data-testid="then-branch"');
    // Three anchors with nothing between them: the runtime picks the branch at mount
    expect(processedContent).toMatch(/^<!--(b\d+)\(--><!--\1\|--><!--\1\)-->$/);
  });

  test('signal conditions without a known compile-time initializer defer initial branch selection', () => {
    const { processedContent } = process(
      '${when(total() > 0, html`<p data-testid="then-branch">then</p>`, html`<p data-testid="else-branch">else</p>`)}',
    );

    expect(processedContent).not.toContain('data-testid="else-branch"');
    expect(processedContent).not.toContain('data-testid="then-branch"');
    expect(processedContent).toMatch(/^<!--(b\d+)\(--><!--\1\|--><!--\1\)-->$/);
  });

  test('constant whenElse expressions still pre-render the chosen branch', () => {
    const { processedContent } = process(
      '${when(1 + 1 === 2, html`<p data-testid="then-branch">then</p>`, html`<p data-testid="else-branch">else</p>`)}',
    );

    expect(processedContent).toContain('data-testid="then-branch"');
    expect(processedContent).not.toContain('data-testid="else-branch">else</p>');
    // The then branch between the first two anchors, nothing between the last two
    expect(processedContent).toMatch(/^<!--(b\d+)\(--><p data-testid="then-branch">then<\/p><!--\1\|--><!--\1\)-->$/);
  });

  test('a when() without an else-branch is one conditional between two anchors; an empty branch shows nothing', () => {
    const { processedContent, whenElseBlocks, conditionals } = process('${when(1 + 1 === 2, html`<p>then</p>`)}');
    expect(whenElseBlocks).toHaveLength(0);
    expect(conditionals).toHaveLength(1);
    expect(conditionals[0]!.templateContent).toBe('<p>then</p>');
    expect(processedContent).toMatch(/^<!--(b\d+)\(--><p>then<\/p><!--\1\)-->$/);
    // An else-branch written empty is the same conditional
    expect(process('${when(1 + 1 === 2, html`<p>then</p>`, html``)}').processedContent).toMatch(
      /^<!--(b\d+)\(--><p>then<\/p><!--\1\)-->$/,
    );

    const emptyThen = process('${when(1 + 1 === 2, html``, html`<p>else</p>`)}');
    expect(emptyThen.whenElseBlocks).toHaveLength(1);
    expect(emptyThen.processedContent).toMatch(/^<!--(b\d+)\(--><!--\1\|--><!--\1\)-->$/);
  });

  test('template literal expressions with nested object literals are parsed intact', () => {
    const { bindings } = process('<p>${`x${{ value: 1 }.value}`}</p>');
    const exprBindings = bindings.filter((binding) => 'expression' in binding);

    expect(exprBindings).toHaveLength(1);
    expect(exprBindings[0]).toMatchObject({
      type: 'text',
      expression: '`x${{ value: 1 }.value}`',
    });
  });

  test('sub-template bindings exclude text bindings owned by nested conditionals', () => {
    const template =
      '<section>' +
      "<div data-value=\"${localExpressionMeta.label + '-' + exprA() + '-' + exprSum()}\">" +
      "${localExpressionMeta.label + '-' + exprA() + '-' + exprSum()}" +
      '</div>' +
      '${when(exprSum() % 2 === 0, html`<b>even-${exprSum()}</b>`)}' +
      '</section>';

    const result = processSubTemplateWithNesting(template, new Map(), 0, 'parent', { detectNonSignalBindings: true });

    expect(result.bindings).toHaveLength(2);
    expect(result.bindings.every((binding) => binding.conditionalId !== 'b0')).toBe(true);
    expect(result.conditionals).toHaveLength(1);
    expect(result.conditionals[0]?.nestedBindings).toHaveLength(1);
  });

  test('a statically pre-rendered nested whenElse branch sits between its first two anchors', () => {
    const inits = new Map<string, string | number | boolean>([['flag', true]]);
    const template = '<div>${when(flag(), html`<p>nested-then</p>`, html`<p>nested-else</p>`)}</div>';

    const result = processSubTemplateWithNesting(template, inits, 0, 'parent', { detectNonSignalBindings: true });

    expect(result.whenElseBlocks).toHaveLength(1);
    const we = result.whenElseBlocks[0]!;
    expect(we.initialValue).toBe(true);
    // The pre-rendered then branch is what the runtime finds between the first two anchors, and the
    // deferred else branch leaves nothing between the last two
    expect(result.processedContent).toBe(
      `<div><!--${we.thenId}(--><p>nested-then</p><!--${we.thenId}|--><!--${we.thenId})--></div>`,
    );
  });

  test('whenElse nested inside a whenElse branch is collected once and does not corrupt adjacent content', () => {
    const inits = new Map<string, string | number | boolean>([
      ['outerGate', true],
      ['innerGate', true],
    ]);
    const template =
      '${when(outerGate(), html`<div>${when(innerGate(), html`<u>a</u>`, html`<u>b</u>`)}</div>`, html`<div>else</div>`)}' +
      '<p>AFTER-MARKER</p>';

    const result = process(template, inits);

    // Inner whenElse is owned by the outer branch's recursive processing — only one top-level block
    expect(result.whenElseBlocks).toHaveLength(1);
    expect(result.whenElseBlocks[0]?.thenWhenElse).toHaveLength(1);
    // Content following the outer whenElse must survive intact
    expect(result.processedContent).toContain('<p>AFTER-MARKER</p>');
  });

  test('a two-branch when() inside a one-branch when() is collected under it, not at the top level', () => {
    const inits = new Map<string, string | number | boolean>([
      ['outerGate', true],
      ['innerGate', true],
    ]);
    const template =
      '${when(outerGate(), html`<div>${when(innerGate(), html`<u>a</u>`, html`<u>b</u>`)}</div>`)}' +
      '<p>AFTER-MARKER</p>';

    const result = process(template, inits);

    expect(result.whenElseBlocks).toHaveLength(0);
    expect(result.conditionals).toHaveLength(1);
    expect(result.conditionals[0]?.nestedWhenElse).toHaveLength(1);
    expect(result.processedContent).toContain('<p>AFTER-MARKER</p>');
  });
});

describe('a condition read at build time', () => {
  const FIRST = new Map<string, string | number | boolean>([
    ['open', true],
    ['shut', false],
    ['count', 3],
    ['none', 0],
    ['name', 'Ada'],
    ['blank', ''],
  ]);
  /** The condition's truth as the component first shows, or undefined when the build does not know it */
  const at = (condition: string, signals: string[] = [...FIRST.keys()]): boolean | undefined =>
    safeEvaluateCondition(condition, signals, FIRST);

  test('constants, the first values of signals, and the operators on them', () => {
    const known: Array<[string, boolean]> = [
      ['open()', true],
      ['!open()', false],
      ['!!name()', true],
      ['shut() || open()', true],
      ['open() && shut()', false],
      ['open() && count()', true],
      ['blank() || none()', false],
      ['blank() ?? open()', false],
      ['null ?? open()', true],
      ['undefined ?? shut()', false],
      ['count() > 2', true],
      ['count() >= 4', false],
      ['count() < 4 && count() <= 3', true],
      ['count() === 3', true],
      ['count() !== 3', false],
      ["count() == '3'", true],
      ["count() != '3'", false],
      ["name() === 'Ada'", true],
      ['name() === `Ada`', true],
      ['name() !== "Grace"', true],
      ['count() + 1 === 4', true],
      ['count() - 3', false],
      ['count() * 2 > 5', true],
      ['count() / 2 === 1.5', true],
      ['count() % 2 === 1', true],
      ["name() + '!' === 'Ada!'", true],
      ['-count() < 0', true],
      ['+blank() === 0', true],
      ["typeof name() === 'string'", true],
      ["typeof count() === 'string'", false],
      ['open() ? count() > 2 : shut()', true],
      ['shut() ? open() : none()', false],
      ['(open())', true],
      ['((count() as number)! satisfies number) > 2', true],
      ['true', true],
      ['false', false],
      ['null', false],
      ['undefined', false],
      ['NaN', false],
      ['Infinity > count()', true],
      ['0x10 === 16', true],
      // What a falsy left side of && decides, the right side does not change
      ['shut() && window.ready', false],
      ['open() || window.ready', true],
    ];
    for (const [condition, expected] of known) expect([condition, at(condition)]).toEqual([condition, expected]);
  });

  test('anything else is not worked out: the branch is chosen as the component mounts', () => {
    const unknown = [
      'ready',
      'window.ready',
      'name().length > 0',
      "name()['length']",
      'name().trim()',
      'Boolean(open())',
      'Math.max(count(), 1) > 0',
      'isOpen(open())',
      'open(1)',
      'props.open()',
      'reopen()',
      '`${name()}` === "Ada"',
      '[count()].length',
      '({ a: 1 }).a',
      'count() ** 2',
      'count() & 1',
      'void 0',
      'open() && window.ready',
      'shut() || window.ready',
      'new Boolean(true)',
      '(() => true)()',
      'function () {}',
      'this',
      'count()++',
      'open = false',
      'open(), shut()',
      'await open()',
      '10n > 1n',
      '/a/.test(name())',
      'open() )(',
      '',
    ];
    for (const condition of unknown) expect([condition, at(condition)]).toEqual([condition, undefined]);
  });

  test('a signal whose first value the build does not know leaves the condition to the mount', () => {
    expect(at('open() || later()', ['open', 'later'])).toBeUndefined();
    // And a name that is not among the signals the condition reads is not one
    expect(at('open()', [])).toBeUndefined();
  });

  test('a first value is a value, whatever its text holds, and a name is a whole name', () => {
    const first = new Map<string, string | number | boolean>([
      ['label', 'a$&b'],
      ['open', true],
      ['reopen', false],
    ]);
    expect(safeEvaluateCondition("label() === 'a$&b'", ['label'], first)).toBe(true);
    expect(safeEvaluateCondition('label() === "a$\'b"', ['label'], first)).toBe(false);
    expect(safeEvaluateCondition('reopen()', ['open', 'reopen'], first)).toBe(false);
    expect(safeEvaluateCondition('reopen() || open()', ['open', 'reopen'], first)).toBe(true);
  });

  test('nothing in a condition is run by the build', () => {
    const scope = globalThis as { __thaneConditionRan?: boolean };
    const mark = 'globalThis.__thaneConditionRan = true; return true';
    const conditions = [
      `Boolean.constructor('${mark}')()`,
      `(0, Object).constructor.constructor('${mark}')()`,
      `open.constructor('${mark}')()`,
      `[].map.constructor('${mark}')()`,
      `open() && Boolean.constructor('${mark}')()`,
      '(() => { globalThis.__thaneConditionRan = true; return true; })()',
      '(globalThis.__thaneConditionRan = true)',
    ];
    try {
      for (const condition of conditions) expect([condition, at(condition)]).toEqual([condition, undefined]);
      expect(scope.__thaneConditionRan).toBeUndefined();
    } finally {
      delete scope.__thaneConditionRan;
    }
  });

  test('a condition the build knows has its branch in the template, and one it does not has none', () => {
    const branches = (condition: string): string =>
      processHtmlTemplateWithConditionals(
        `${'$'}{when(${condition}, html\`<p>then</p>\`, html\`<p>else</p>\`)}`,
        FIRST,
        0,
      ).processedContent.replace(/<!--[^>]*-->/g, '');
    expect(branches('count() > 2 && !shut()')).toBe('<p>then</p>');
    expect(branches("name() === 'Grace'")).toBe('<p>else</p>');
    expect(branches('name().length > 2')).toBe('');
    expect(branches("Boolean.constructor('return true')()")).toBe('');
  });
});
