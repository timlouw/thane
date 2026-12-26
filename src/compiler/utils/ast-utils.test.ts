import { describe, expect, test } from 'bun:test';
import * as ts from 'typescript/ast';
import { parse } from '../typescript.js';
import { bare, expressionIsNeverNullish, getSetupFunction, replaceReferences, unwrapParens } from './ast-utils.js';

describe('replaceReferences', () => {
  test('preserves explicit object property keys while renaming values', () => {
    expect(replaceReferences('{ product: product, nested: product.id }', 'product', 'item')).toBe(
      '{ product: item, nested: item.id }',
    );
  });

  test('expands shorthand properties to preserve original key name', () => {
    expect(replaceReferences('{ product, count: product.count }', 'product', 'item')).toBe(
      '{ product: item, count: item.count }',
    );
  });

  test('supports expression replacements (not only identifiers)', () => {
    expect(replaceReferences('{ product }', 'product', 'product$()')).toBe('{ product: product$() }');
    expect(replaceReferences('select(product)', 'product', 'product$()')).toBe('select(product$())');
  });

  test('does not rename property-access names', () => {
    expect(replaceReferences('obj.product + product', 'product', 'item')).toBe('obj.product + item');
  });

  test('keeps the text of everything else: a tagged template stays html`…`', () => {
    expect(replaceReferences('show(row, html`<b>${row.name}</b>`)', 'row', 'item')).toBe(
      'show(item, html`<b>${item.name}</b>`)',
    );
    expect(replaceReferences("row.a  +  'row' // row", 'row', 'item')).toBe("item.a  +  'row' // row");
  });

  test('a function that declares the name shadows it', () => {
    expect(replaceReferences('rows.map((row) => row.id).concat(row)', 'row', 'item')).toBe(
      'rows.map((row) => row.id).concat(item)',
    );
    expect(replaceReferences('rows.find(({ row }) => row).x + row', 'row', 'item')).toBe(
      'rows.find(({ row }) => row).x + item',
    );
  });

  test('with `read`, a call of the name without arguments is replaced whole, and every other reference as before', () => {
    const rewrite = (expr: string): string => replaceReferences(expr, 'row', 'row$()', 'row$v()');
    expect(rewrite('row().name + pick(row)')).toBe('row$v().name + pick(row$())');
    expect(rewrite('row({ ...row(), on: false })')).toBe('row$()({ ...row$v(), on: false })');
    expect(rewrite('{ row, name: row().name }')).toBe('{ row: row$(), name: row$v().name }');
    expect(rewrite('html`<b>${row().name}</b>`')).toBe('html`<b>${row$v().name}</b>`');
    // Not a read of the name: a method of it, a method named like it, an optional call
    expect(rewrite('row.peek() + list.row() + row?.()')).toBe('row$().peek() + list.row() + row$()?.()');
    expect(rewrite('rows.map((row) => row()).concat(row())')).toBe('rows.map((row) => row()).concat(row$v())');
  });
});

describe('expressionIsNeverNullish', () => {
  test('text, a template, a number, a sum, and a conditional or a fallback that ends in one', () => {
    for (const expression of [
      "'on'",
      '`a ${b()}`',
      '`plain`',
      '3',
      "active() ? 'on' : ''",
      "(a() ? 'x' : b() ? 'y' : `z${c()}`)",
      "'btn ' + kind()",
      "kind() ?? ''",
      "kind() || 'none'",
      "row.look ?? (wide() ? 'wide' : 'narrow')",
    ]) {
      expect([expression, expressionIsNeverNullish(expression)]).toEqual([expression, true]);
    }
  });

  test('a read, a call, and a conditional or a fallback that can end in nothing', () => {
    for (const expression of [
      'kind()',
      'row.look',
      "active() ? 'on' : undefined",
      "active() ? 'on' : null",
      "active() && 'on'",
      'a() ?? b()',
      'a() || b()',
      'undefined',
      'String(kind())',
      'not an expression (',
    ]) {
      expect([expression, expressionIsNeverNullish(expression)]).toEqual([expression, false]);
    }
  });
});

/** The first call expression in `source`. */
const firstCall = (source: string): ts.CallExpression => {
  const sf = parse('x.ts', source);
  let found: ts.CallExpression | undefined;
  const visit = (node: ts.Node): void => {
    if (!found && ts.isCallExpression(node)) found = node;
    if (!found) node.forEachChild(visit);
  };
  visit(sf);
  if (!found) throw new Error(`no call in ${source}`);
  return found;
};

/** The expression of the first expression statement in `source`. */
const firstExpression = (source: string): ts.Expression => {
  const sf = parse('x.ts', source);
  const statement = sf.statements[0];
  if (!statement || !ts.isExpressionStatement(statement)) throw new Error(`no expression in ${source}`);
  return statement.expression;
};

const setupText = (source: string) => {
  const call = firstCall(source);
  const setup = getSetupFunction(call);
  return setup && [ts.SyntaxKind[setup.kind], setup.getText()];
};

describe('getSetupFunction', () => {
  test('a component: the setup is the first argument', () => {
    expect(setupText('defineComponent(() => ({ template: html`` }))')).toEqual([
      'ArrowFunction',
      '() => ({ template: html`` })',
    ]);
    expect(setupText('defineComponent(function () { return {}; })')).toEqual([
      'FunctionExpression',
      'function () { return {}; }',
    ]);
    expect(setupText("defineComponent(() => ({}), __tpl, 'extra')")).toEqual(['ArrowFunction', '() => ({})']);
  });

  test("a page: the setup is the second argument, after its route's pattern", () => {
    expect(setupText("definePage('/users/:id', (ctx) => ({}))")).toEqual(['ArrowFunction', '(ctx) => ({})']);
    expect(setupText("definePage('/users/:id', function setup() { return {}; })")).toEqual([
      'FunctionExpression',
      'function setup() { return {}; }',
    ]);
  });

  test('a page that loads its data: the setup is the third argument, after the load', () => {
    expect(setupText("definePage('/users/:id', loadUser, () => ({}))")).toEqual(['ArrowFunction', '() => ({})']);
    expect(setupText("definePage('/users/:id', async () => 1, (ctx) => ({}))")).toEqual([
      'ArrowFunction',
      '(ctx) => ({})',
    ]);
    expect(setupText("definePage('/users/:id', () => ({}), setup)")).toBeUndefined();
  });

  test('a component whose call starts with a selector (THANE409): the setup is the second argument', () => {
    expect(setupText("defineComponent('x-card', () => ({}))")).toEqual(['ArrowFunction', '() => ({})']);
    expect(setupText('defineComponent(`x-card`, () => ({}))')).toEqual(['ArrowFunction', '() => ({})']);
  });

  test('the argument is chosen by its place alone: a function first of two is not the setup of a page', () => {
    expect(setupText('definePage(() => ({}), other)')).toBeUndefined();
    expect(setupText('defineComponent(other, () => ({}))')).toBeUndefined();
  });

  test('anything other than an arrow function or function expression gives undefined', () => {
    expect(setupText('defineComponent(setup)')).toBeUndefined();
    expect(setupText("definePage('/users/:id', setup)")).toBeUndefined();
    expect(setupText("defineComponent('x-card')")).toBeUndefined();
    expect(setupText('defineComponent()')).toBeUndefined();
    expect(setupText('defineComponent((() => ({})))')).toBeUndefined();
  });

  test('returns the argument node itself', () => {
    const call = firstCall("definePage('/users/:id', () => ({}))");
    expect(getSetupFunction(call)).toBe(call.arguments[1] as ts.ArrowFunction);
  });
});

describe('unwrapParens', () => {
  test('a non-parenthesised expression is returned as it is', () => {
    const expr = firstExpression('x;');
    expect(unwrapParens(expr)).toBe(expr);
  });

  test('any number of parentheses is removed', () => {
    for (const source of ['(x);', '((x));', '(((({ a: 1 }))));']) {
      const inner = unwrapParens(firstExpression(source));
      expect(ts.isParenthesizedExpression(inner)).toBe(false);
      expect(inner.getText()).toBe(source.replace(/^\(+|\)+;$/g, ''));
    }
  });

  test('only parentheses are unwrapped: a cast or a comma expression stays', () => {
    const cast = unwrapParens(firstExpression('((x as T));'));
    expect(ts.isAsExpression(cast)).toBe(true);
    const comma = unwrapParens(firstExpression('((a, b));'));
    expect(ts.isBinaryExpression(comma)).toBe(true);
  });

  test('the body of a concise arrow unwraps to its object literal', () => {
    const call = firstCall('defineComponent(() => (({ template: html`` })))');
    const setup = getSetupFunction(call) as ts.ArrowFunction;
    const body = unwrapParens(setup.body as ts.Expression);
    expect(ts.isObjectLiteralExpression(body)).toBe(true);
  });
});

describe('bare', () => {
  test('is the value inside parentheses, `!`, `as` and `satisfies`', () => {
    expect(bare(firstExpression('(((a as const) satisfies B)!);')).getText()).toBe('a');
    expect(bare(firstExpression('f(a);')).getText()).toBe('f(a)');
  });
});
