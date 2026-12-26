/**
 * The reactivity rules: docs/reactivity-rules.md is run as it is written, so that the page cannot say what the
 * compiler does not do.
 *
 * The page is the fixture. Each of its examples is built as a project of its own (examples.ts): one with the
 * build's output under it has to make the build print exactly that, and any other has to pass with nothing
 * reported. A rule is a heading `### SG-2. The rule in one line` under an anchor of its number, and has an
 * example of each kind. A diagnostic code is either the code of a rule's failing example or one of the codes
 * of form listed here, so a new code cannot be left out of the page without a decision.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ErrorCode } from '../errors.js';
import { checkExample, filesOfExample, readExamplePage, type ExamplePage } from './examples.js';

const PAGE = 'docs/reactivity-rules.md';
const page = readExamplePage(readFileSync(join(process.cwd(), PAGE), 'utf8'));

/**
 * The codes that are no rule of this page: they are about how a component and its templates are declared, what
 * markup a template may hold, and the project. Each has its entry in docs/lint-rules.md.
 */
const FORM: readonly ErrorCode[] = [
  // How a component, its templates and its imports are declared
  ErrorCode.NO_DEFAULT_EXPORT_COMPONENT,
  ErrorCode.NO_CONDITIONAL_TEMPLATE_INIT,
  ErrorCode.COMPONENT_CONST_DECLARATION,
  ErrorCode.NO_ALIASED_COMPONENT_EXPORT,
  ErrorCode.DUPLICATE_MOUNT_TARGET,
  ErrorCode.SINGLE_RETURN_OBJECT,
  ErrorCode.NO_ALIASED_THANE_IMPORT,
  ErrorCode.NO_UNKNOWN_COMPONENT_KEY,
  ErrorCode.SHARED_SELECTOR,
  // What a template's markup may hold
  ErrorCode.FOREIGN_NAME,
  ErrorCode.VALUE_AS_TEXT,
  ErrorCode.TEMPLATE_STRUCTURE,
  ErrorCode.BINDING_NAME_COLLISION,
  ErrorCode.EVENT_MODIFIER,
  ErrorCode.TAG_VALUE,
  // The project and the build itself
  ErrorCode.FILE_NOT_FOUND,
  ErrorCode.PLUGIN_ERROR,
  ErrorCode.UNCHECKED_SOURCE,
  // What a link and a stylesheet name
  ErrorCode.NO_DEAD_LINK,
  ErrorCode.COMPONENT_SELECTOR,
];

/** What is wrong with a page's rules, one line each: their layout, their numbers and the examples each has */
const problemsOf = ({ rules, examples, problems }: ExamplePage): string[] => {
  const found = [...problems];
  const next = new Map<string, number>();
  for (const rule of rules) {
    const [prefix, number] = rule.id.split('-') as [string, string];
    const expected = next.get(prefix) ?? 1;
    if (Number(number) !== expected) found.push(`${rule.id}: the next rule of its part is ${prefix}-${expected}`);
    next.set(prefix, Number(number) + 1);
    if (!rule.anchored) found.push(`${rule.id}: its heading is not under \`<a id="${rule.id.toLowerCase()}"></a>\``);
    const own = examples.filter((example) => example.rule === rule.id);
    if (!own.some((example) => example.prints === null)) found.push(`${rule.id}: no example that builds`);
    if (!own.some((example) => example.prints !== null)) found.push(`${rule.id}: no example that the build refuses`);
  }
  return found;
};

/** The codes of the diagnostics a page's failing examples show */
const codesOf = ({ examples }: ExamplePage): Set<string> =>
  new Set(
    examples.flatMap((example) =>
      [...(example.prints ?? '').matchAll(/ (?:error|warning) (THANE\d{3}): /g)].map((m) => m[1]!),
    ),
  );

describe('docs/reactivity-rules.md is laid out as numbered rules', () => {
  test('each rule has its anchor, the next number of its part, an example that builds and one that does not', () => {
    expect(page.rules.length).toBeGreaterThan(0);
    expect(problemsOf(page)).toEqual([]);
  });

  test('every diagnostic code is the code of a rule here, or one of the codes of form', () => {
    const shown = codesOf(page);
    const form = new Set<string>(FORM);
    const missing = Object.values(ErrorCode).filter((code) => !shown.has(code) && !form.has(code));
    expect(missing).toEqual([]);
    // The list stays what it says: a code a rule shows is no code of form
    expect([...form].filter((code) => shown.has(code))).toEqual([]);
  });
});

describe('every example of docs/reactivity-rules.md does what the page says', () => {
  for (const example of page.examples) {
    const where = `${example.rule ?? 'outside the rules'}, line ${example.line}`;
    if (example.prints === null) {
      test(`${where}: builds, with nothing reported`, async () => {
        expect(await checkExample(example.code)).toBe('');
      }, 60_000);
    } else {
      test(`${where}: the build prints what the page shows`, async () => {
        expect(await checkExample(example.code)).toBe(example.prints!);
      }, 60_000);
    }
  }
});

describe('the reading of a page of rules', () => {
  const lines = (...text: string[]): string => text.join('\n');
  const RULE = ['<a id="sg-1"></a>', '', '### SG-1. A signal is read by calling it', ''];
  const BUILDS = ['```ts', 'export const a = 1;', '```', ''];
  const FAILS = [
    '```ts',
    "export const a: number = 'one';",
    '```',
    '',
    '```text',
    'src/main.ts:1:14 - error TS2322: …',
    '```',
    '',
  ];

  test('a rule is a heading with its number, and an example is a `ts` block with, or without, its output', () => {
    const read = readExamplePage(lines('# Rules', '', ...RULE, ...BUILDS, 'Not this:', '', ...FAILS));
    expect(read.problems).toEqual([]);
    expect(read.rules).toEqual([{ id: 'SG-1', line: 5, statement: 'A signal is read by calling it', anchored: true }]);
    expect(read.examples).toEqual([
      { rule: 'SG-1', line: 8, code: 'export const a = 1;\n', prints: null },
      {
        rule: 'SG-1',
        line: 14,
        code: "export const a: number = 'one';\n",
        prints: 'src/main.ts:1:14 - error TS2322: …',
      },
    ]);
    expect(problemsOf(read)).toEqual([]);
  });

  test('reports a rule without its anchor, out of order, or without an example of each kind', () => {
    const read = readExamplePage(lines('### SG-2. A rule', '', ...BUILDS, ...RULE, ...FAILS));
    expect(problemsOf(read)).toEqual([
      'SG-2: the next rule of its part is SG-1',
      'SG-2: its heading is not under `<a id="sg-2"></a>`',
      'SG-2: no example that the build refuses',
      'SG-1: the next rule of its part is SG-3',
      'SG-1: no example that builds',
    ]);
  });

  test('reports output that follows no example, a block in another language, and a heading that is nearly a rule', () => {
    const read = readExamplePage(
      lines(
        '### SG-1 A rule without its full stop',
        '',
        ...BUILDS,
        'Text between.',
        '',
        '```text',
        'x',
        '```',
        '',
        '```js',
        'x',
        '```',
      ),
    );
    expect(read.problems).toEqual([
      "line 1: a rule's heading is `### SG-2. The rule in one line`",
      'line 9: a `text` block that follows no example',
      'line 13: a block that is neither `ts` nor `text`',
    ]);
  });

  test('an example names its files: a line `// store.ts` starts `src/store.ts`, and the rest is the entry', () => {
    expect(filesOfExample('export const a = 1;\n')).toEqual({ 'src/main.ts': 'export const a = 1;\n' });
    expect(
      filesOfExample(
        lines('// store.ts', 'export const a = 1;', '', '// main.ts', "import { a } from './store.js';", '', 'a;', ''),
      ),
    ).toEqual({
      'src/store.ts': 'export const a = 1;\n',
      'src/main.ts': "import { a } from './store.js';\n\na;\n",
    });
  });

  test('an example is checked with its types: a type error is printed as the build prints it', async () => {
    expect(await checkExample("export const total: number = 'one';\n")).toBe(
      "src/main.ts:1:14 - error TS2322: Type 'string' is not assignable to type 'number'.",
    );
    expect(await checkExample('export const total: number = 1;\n')).toBe('');
  }, 60_000);

  test('fails on the real page when an example is given a line the build refuses', async () => {
    const real = page.examples.find((example) => example.rule === 'SG-2' && example.prints === null)!;
    const changed = real.code.replace('computed(() => count() * 2)', 'count() * 2').replace('${double()}', '${double}');
    expect(changed).not.toBe(real.code);
    expect(await checkExample(changed)).toContain(' - error THANE417: `double` was read once from `count()`');
  }, 60_000);
});
