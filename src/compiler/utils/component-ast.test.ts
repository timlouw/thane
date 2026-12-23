import { describe, expect, test } from 'bun:test';
import ts from 'typescript';
import { constantOf, getSetupFunction, unwrapParens, writtenValue } from './component-ast.js';

/** The first call expression in `source`. */
const firstCall = (source: string): ts.CallExpression => {
  const sf = ts.createSourceFile('x.ts', source, ts.ScriptTarget.Latest, true);
  let found: ts.CallExpression | undefined;
  const visit = (node: ts.Node): void => {
    if (!found && ts.isCallExpression(node)) found = node;
    if (!found) ts.forEachChild(node, visit);
  };
  visit(sf);
  if (!found) throw new Error(`no call in ${source}`);
  return found;
};

/** The expression of the first expression statement in `source`. */
const firstExpression = (source: string): ts.Expression => {
  const sf = ts.createSourceFile('x.ts', source, ts.ScriptTarget.Latest, true);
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
    expect(setupText("definePage('/users/:id', () => ({}), __tpl)")).toEqual(['ArrowFunction', '() => ({})']);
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

describe('constantOf', () => {
  /** What the `name` in `use(name)` is declared with */
  const constant = (source: string): string | undefined => {
    const sf = ts.createSourceFile('x.ts', source, ts.ScriptTarget.Latest, true);
    let read: ts.Identifier | undefined;
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && node.expression.getText() === 'use') read = node.arguments[0] as ts.Identifier;
      ts.forEachChild(node, visit);
    };
    visit(sf);
    return constantOf(read!)?.getText();
  };

  test('is the nearest declaration around the read, wherever else the name is declared', () => {
    expect(constant('const a = 1; { const a = 2; } use(a);')).toBe('1');
    expect(constant('const a = 1; const f = () => { const a = 2; use(a); };')).toBe('2');
    expect(constant('const f = () => { const a = 2; }; const g = () => { use(a); }; const a = 3;')).toBe('3');
  });

  test('is none where the name is a parameter, an import, a function or a part of a pattern', () => {
    expect(constant('const a = 1; const f = (a) => use(a);')).toBeUndefined();
    expect(constant('const a = 1; const f = ({ a }) => { use(a); };')).toBeUndefined();
    expect(constant("import { a } from './a.js'; use(a);")).toBeUndefined();
    expect(constant('const a = 1; { function a() {} use(a); }')).toBeUndefined();
    expect(constant('const a = 1; for (const a of list) use(a);')).toBeUndefined();
  });
});

describe('writtenValue', () => {
  test('is the expression inside parentheses, as and satisfies', () => {
    expect(writtenValue(firstExpression('((a as const) satisfies B);')).getText()).toBe('a');
    expect(writtenValue(firstExpression('f(a);')).getText()).toBe('f(a)');
  });
});
