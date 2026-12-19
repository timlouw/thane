/**
 * THANE431 (computed-reads-later-declaration): a computed or a linked signal whose function reads a `const` or a
 * `let` that is declared after it, which does not exist yet when the computed works out its first value.
 *
 * The rule reads syntax alone. A build that the rule stops, and the runtime error it stands for, are at the end.
 */
import { describe, expect, test } from 'bun:test';
import ts from 'typescript';
import { ErrorCode } from '../../errors.js';
import { computed } from '../../../runtime/signal.js';
import { checkFiles } from '../../testing/examples.js';
import { computedReadsLaterDeclaration } from './rules/index.js';

/** What the rule reports for a source: each diagnostic as its line and its two sentences */
const lint = (source: string): string[] => {
  const sourceFile = ts.createSourceFile('test.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const diagnostics = computedReadsLaterDeclaration.check(sourceFile, 'test.ts');
  for (const diagnostic of diagnostics) {
    expect(diagnostic.code).toBe(ErrorCode.COMPUTED_READS_LATER_DECLARATION);
    expect(diagnostic.severity).toBe('error');
  }
  return diagnostics.map((diagnostic) => `${diagnostic.location?.line}: ${diagnostic.message} ${diagnostic.fix}`);
};

const LATER = (what: string, name: string): string =>
  `${what} reads \`${name}\` as it is made, and \`${name}\` is declared after it, so the read throws. ` +
  `Declare \`${name}\` above it; if \`${name}\` reads it as well, work one of the two out from the signals both read.`;

/** A component whose setup is `setup` */
const setup = (lines: string): string => `import { computed, defineComponent, html, linked, signal } from 'thane';
export const App = defineComponent(() => {
  const count = signal(1);
${lines}
  return html\`<p>\${count()}</p>\`;
});
`;

describe('THANE431: a computed that reads a name declared after it', () => {
  test('two computeds that read each other: the first one made is reported, with both names', () => {
    expect(lint(setup('  const a = computed(() => b() + 1);\n  const b = computed(() => a() + 1);'))).toEqual([
      `4: ${LATER('The computed `a`', 'b')}`,
    ]);
  });

  test('a read in a branch that the first run may not take', () => {
    expect(
      lint(
        setup(
          '  const a = computed(() => (count() > 1 ? b() : 1));\n  const b = computed(() => (count() > 1 ? 2 : a()));',
        ),
      ),
    ).toEqual([`4: ${LATER('The computed `a`', 'b')}`]);
  });

  test('a value that is no signal, a `let`, and a name read twice, which is reported once', () => {
    expect(lint(setup('  const a = computed(() => count() * rate + rate);\n  const rate = 2;'))).toEqual([
      `4: ${LATER('The computed `a`', 'rate')}`,
    ]);
    expect(lint(setup('  const a = computed(() => count() * rate);\n  let rate = 2;'))).toEqual([
      `4: ${LATER('The computed `a`', 'rate')}`,
    ]);
  });

  test('in the callback of an array method the function calls', () => {
    expect(
      lint(setup('  const a = computed(() => [1, 2].map((n) => n * b()));\n  const b = computed(() => count());')),
    ).toEqual([`4: ${LATER('The computed `a`', 'b')}`]);
  });

  test('a linked signal, one held by an object, and one without a name', () => {
    expect(
      lint(
        setup(
          '  const a = linked(() => b());\n  const form = { name: computed(() => b()) };\n  use(computed(() => b()));\n  const b = computed(() => count());',
        ),
      ),
    ).toEqual([
      `4: ${LATER('The linked signal `a`', 'b')}`,
      `5: ${LATER('The computed `name`', 'b')}`,
      `6: ${LATER('A computed', 'b')}`,
    ]);
  });

  test('at the top of a module, in a block of a setup, and in one declaration list', () => {
    expect(
      lint(
        "import { computed, signal } from 'thane';\nexport const a = computed(() => b());\nexport const b = signal(1);\n",
      ),
    ).toEqual([`2: ${LATER('The computed `a`', 'b')}`]);
    expect(lint(setup('  if (count()) {\n    const a = computed(() => b());\n  }\n  const b = signal(1);'))).toEqual([
      `5: ${LATER('The computed `a`', 'b')}`,
    ]);
    expect(lint(setup('  const a = computed(() => b()), b = signal(1);'))).toEqual([
      `4: ${LATER('The computed `a`', 'b')}`,
    ]);
  });

  test('a long name is cut short', () => {
    const name = 'total'.repeat(10);
    const [reported] = lint(setup(`  const a = computed(() => ${name}());\n  const ${name} = signal(1);`));
    expect(reported).toContain('reads `totaltotaltotaltota…` as it is made');
  });
});

describe('THANE431: what it leaves alone', () => {
  test('a name declared before the computed, a function declaration, an import and a global', () => {
    expect(lint(setup('  const b = signal(1);\n  const a = computed(() => b());'))).toEqual([]);
    expect(
      lint(setup('  const a = computed(() => twice(count()));\n  function twice(n: number) {\n    return n * 2;\n  }')),
    ).toEqual([]);
    expect(
      lint(
        `import { computed } from 'thane';\nimport { b } from './store.js';\nconst a = computed(() => b() + Math.max(1, window.innerWidth));\n`,
      ),
    ).toEqual([]);
  });

  test('a computed made in a function, which runs once the name exists', () => {
    expect(
      lint(setup('  const make = () => computed(() => b());\n  const b = signal(1);\n  const a = make();')),
    ).toEqual([]);
  });

  test('a function the computed makes and hands on, or a callback of what is no array method', () => {
    expect(lint(setup('  const a = computed(() => ({ pick: () => b() }));\n  const b = signal(1);'))).toEqual([]);
    expect(lint(setup('  const a = computed(() => later(() => b()));\n  const b = signal(1);'))).toEqual([]);
  });

  test('an async computed, which starts when it is first read', () => {
    expect(lint(setup('  const a = computed(async () => b());\n  const b = signal(1);'))).toEqual([]);
  });

  test('a parameter, a local of the function and a property with the name', () => {
    expect(lint(setup('  const a = computed(() => [1].map((b) => b + 1));\n  const b = signal(1);'))).toEqual([]);
    expect(lint(setup('  const a = computed(() => { const b = 2; return b; });\n  const b = signal(1);'))).toEqual([]);
    expect(lint(setup('  const a = computed(() => ({ b: 1 }).b + store.b());\n  const b = signal(1);'))).toEqual([]);
  });

  test('a name in a type', () => {
    expect(lint(setup('  const a = computed((): typeof b | undefined => undefined);\n  const b = signal(1);'))).toEqual(
      [],
    );
  });
});

describe('THANE431: what it stands for', () => {
  test('the read throws when the computed is made, and reading the computed throws it', () => {
    const later = (): number => {
      const a = computed(() => b() + 1);
      const b = computed(() => 2);
      return a();
    };
    expect(later).toThrow(ReferenceError);
  });

  test('a build stops at it, with both names', async () => {
    const printed = await checkFiles({
      'src/main.ts': `import { computed, defineComponent, html, type ReadonlySignal } from 'thane';

export const App = defineComponent(() => {
  const a: ReadonlySignal<number> = computed(() => b() + 1);
  const b: ReadonlySignal<number> = computed(() => a() + 1);
  return html\`<p>\${a()}</p>\`;
});
`,
    });
    expect(printed).toBe(
      [
        'src/main.ts:4:52 - error THANE431: The computed `a` reads `b` as it is made, and `b` is declared after it, so the read throws.',
        '  fix: Declare `b` above it; if `b` reads it as well, work one of the two out from the signals both read.',
        '  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane431',
      ].join('\n'),
    );
  }, 60_000);
});
