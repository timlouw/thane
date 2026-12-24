/**
 * The one module that runs the TypeScript compiler (typescript.ts), and how it is reached on Linux and macOS
 * (typescript-transport.ts): what a tree is, what a program reads, and a compiler that ended is started again.
 */
import { describe, expect, test } from 'bun:test';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import * as ts from 'typescript/ast';
import { API } from 'typescript/sync';
import { version } from 'typescript';
import {
  createModuleResolver,
  createProgram,
  errorsOf,
  parse,
  parseExpression,
  slashes,
  syntaxErrors,
} from './typescript.js';
import { openTransport } from './typescript-transport.js';

/** Where Bun gives a child's streams no descriptor, and TypeScript is given a transport */
const onPosix = process.platform !== 'win32';

describe('a parse', () => {
  test('is a whole tree of a file that need not exist, with its parents and the text as written', () => {
    const text = 'export const a = html`<p>\r\n${n()}</p>`;\r\n';
    const file = parse('nowhere/a.ts', text);
    expect(file.text).toBe(text);
    const names: string[] = [];
    const visit = (node: ts.Node): void => {
      if (ts.isIdentifier(node)) names.push(`${node.text} in ${ts.SyntaxKind[node.parent.kind]}`);
      node.forEachChild(visit);
    };
    visit(file);
    expect(names).toEqual(['a in VariableDeclaration', 'html in TaggedTemplateExpression', 'n in CallExpression']);
  });

  test('is of the language the name says, and gives the errors of a source by themselves', () => {
    // A cast in TypeScript, an element in TSX
    const first = (name: string) => (parse(name, '<T>(a);').statements[0] as ts.ExpressionStatement).expression;
    expect(ts.isTypeAssertion(first('a.ts'))).toBe(true);
    expect(ts.isTypeAssertion(first('a.tsx'))).toBe(false);
    expect(syntaxErrors('a.ts', 'const a = ;').map(({ code, pos }) => ({ code, pos }))).toEqual([
      { code: 1109, pos: 10 },
    ]);
    expect(syntaxErrors('a.ts', 'const a: number = "of another type";')).toEqual([]);
  });
});

test('a program reads the files it is given in the place of the ones on disk', () => {
  const [entry, other] = ['entry.ts', 'other.ts'].map((name) => slashes(join(import.meta.dir, name))) as [
    string,
    string,
  ];
  const files = new Map([
    [entry, "import { n } from './other.js';\nexport const s: string = n;\n"],
    [other, 'export const n = 1;\n'],
  ]);
  const errors = () => {
    const { program, end } = createProgram([entry], { strict: true, lib: ['lib.es2022.d.ts'], types: [] }, files);
    const found = errorsOf(program).map(({ fileName, code }) => ({ fileName: String(fileName), code }));
    end();
    return found;
  };
  expect(errors()).toEqual([{ fileName: entry, code: 2322 }]);
  files.set(other, "export const n = 'one';\n");
  expect(errors()).toEqual([]);
});

test('a question that fails ends its compiler, and the next question starts another', () => {
  // JSON has no such number, so the compiler cannot be asked
  expect(() => createModuleResolver({ lib: [1n] } as never)).toThrow();
  expect(parse('a.ts', 'a;').statements.length).toBe(1);
});

describe.if(onPosix)('the transport where Bun gives no descriptor', () => {
  test('carries a question and an answer larger than its buffer', () => {
    const api = new API({ transport: openTransport(process.cwd(), true) });
    const text = `export const long = '${'é'.repeat(300_000)}';\n`.repeat(3);
    const lease = api.createSourceFile('/a.ts', text);
    expect(lease.sourceFile.text).toBe(text);
    expect(lease.sourceFile.statements.length).toBe(3);
    api.close();
  });

  test('says so when the compiler has ended', () => {
    const transport = openTransport(process.cwd(), true);
    transport.close();
    expect(() => transport.requestSync('ping', '')).toThrow();
  });

  test('is still needed: with descriptors on a stream of a child, typescript-transport.ts goes', () => {
    const child = spawn('/bin/cat', { stdio: 'pipe' });
    const { _handle } = child.stdout as unknown as { _handle?: { fd?: number } };
    child.kill();
    expect(_handle?.fd).toBeUndefined();
  });
});

test('an expression is read in parentheses, and once', () => {
  const file = parseExpression('count() + 1');
  const [statement] = file.statements;
  expect(statement && ts.isExpressionStatement(statement) && ts.isParenthesizedExpression(statement.expression)).toBe(
    true,
  );
  expect(parseExpression('count() + 1')).toBe(file);
  expect(parseExpression('count()')).not.toBe(file);
});

test("Bun's type checker is of the TypeScript the compiler asks", () => {
  // A build asks Bun whether there is a type error, and TypeScript for the errors
  expect(process.versions['typescript']).toBe(version);
});
