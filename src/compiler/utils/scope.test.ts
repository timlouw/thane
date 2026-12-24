import { describe, expect, test } from 'bun:test';
import * as ts from 'typescript/ast';
import { parse } from '../typescript.js';
import { constValue, valueOf } from './scope.js';

describe('valueOf', () => {
  /** What the `name` in `use(name)` is declared with */
  const constant = (source: string): string | undefined => {
    const sf = parse('x.ts', source);
    let read: ts.Identifier | undefined;
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && node.expression.getText() === 'use') read = node.arguments[0] as ts.Identifier;
      node.forEachChild(visit);
    };
    visit(sf);
    return valueOf(read!)?.getText();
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

  test('constValue is that of a `const`, inside what changes nothing of it', () => {
    const value = (source: string): string | undefined => {
      const statement = parse('x.ts', source).statements.at(-1);
      return constValue((statement as ts.ExpressionStatement).expression as ts.Identifier)?.getText();
    };
    expect(value('const a = (1 as const)!; a;')).toBe('1');
    expect(value('let a = 1; a;')).toBeUndefined();
  });
});
