/**
 * THANE430 (optimistic-reads-its-computed): an optimistic value worked out from a read of the async computed it is
 * given over.
 *
 * The first part runs the rule on syntax alone, which knows the async computeds a file declares. The second builds
 * a project, where a store's async computed is known by its type.
 */
import { describe, expect, test } from 'bun:test';
import ts from 'typescript';
import { ErrorCode } from '../../errors.js';
import { checkFiles } from '../../testing/examples.js';
import { UNTYPED } from '../../utils/callee-kinds.js';
import { optimisticReadsItsComputed } from './rules/index.js';

/** What the rule reports for a source: each diagnostic as its line and its two sentences */
const lint = (source: string): string[] => {
  const sourceFile = ts.createSourceFile('test.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const diagnostics = optimisticReadsItsComputed.check(sourceFile, 'test.ts', UNTYPED);
  for (const diagnostic of diagnostics) {
    expect(diagnostic.code).toBe(ErrorCode.OPTIMISTIC_READS_ITS_COMPUTED);
    expect(diagnostic.severity).toBe('error');
  }
  return diagnostics.map((diagnostic) => `${diagnostic.location?.line}: ${diagnostic.message} ${diagnostic.fix}`);
};

const HEAD = `import { action, computed, signal } from 'thane';
const id = signal(1);
const likes = computed(async () => api.likes(id()));
const cart = computed(async () => api.cart());
`;

/** A module whose action's function is `body` */
const saving = (body: string): string => `${HEAD}export const like = action(async (n: number) => {
  ${body}
  await api.save(n);
});
`;

const VALUE = (name: string, fix: string): string =>
  `\`${name}.optimistic()\` is worked out from \`${name}()\`, and covers any value that loads before the save ends. ` +
  `Give it a function of the value it covers: \`${name}.optimistic(${fix})\`.`;
const IN_FUNCTION = (name: string, parameter: string): string =>
  `The function given to \`${name}.optimistic()\` reads \`${name}()\`, the value on screen, and not the one it is applied over. ` +
  `Read the value it is given in place of \`${name}()\`: \`(${parameter}) => …\`.`;

describe('THANE430: an optimistic value worked out from a read of its computed', () => {
  test('a value: the fix is the function of the value it covers, written out', () => {
    expect(lint(saving('likes.optimistic((likes() ?? 0) + 1);'))).toEqual([
      `6: ${VALUE('likes', '(shown) => (shown ?? 0) + 1')}`,
    ]);
  });

  test('a list, an object, and a value given with a key', () => {
    expect(lint(saving('cart.optimistic([...(cart() ?? []), n]);'))).toEqual([
      `6: ${VALUE('cart', '(shown) => [...(shown ?? []), n]')}`,
    ]);
    expect(lint(saving('likes.optimistic({ ...likes(), n });'))).toEqual([
      `6: ${VALUE('likes', '(shown) => ({ ...shown, n })')}`,
    ]);
    expect(lint(saving('cart.optimistic(cart().map((row) => row + n), { key: n });'))).toEqual([
      `6: ${VALUE('cart', '(shown) => shown.map((row) => row + n), …')}`,
    ]);
  });

  test('a value that already names something `shown` takes `current`', () => {
    expect(lint(saving('const shown = 1;\n  likes.optimistic(likes() + shown);'))).toEqual([
      `7: ${VALUE('likes', '(current) => current + shown')}`,
    ]);
  });

  test('a read in the function it is given: the fix names the parameter', () => {
    expect(lint(saving('cart.optimistic((rows) => [...cart(), n]);'))).toEqual([`6: ${IN_FUNCTION('cart', 'rows')}`]);
    expect(lint(saving('cart.optimistic((rows) => rows.filter((row) => cart().includes(row)));'))).toEqual([
      `6: ${IN_FUNCTION('cart', 'rows')}`,
    ]);
    expect(lint(saving('cart.optimistic(() => [...cart(), n]);'))).toEqual([`6: ${IN_FUNCTION('cart', 'shown')}`]);
  });

  test('one report for an optimistic value that reads its computed twice', () => {
    expect(lint(saving('likes.optimistic(likes() + likes());'))).toEqual([
      `6: ${VALUE('likes', '(shown) => shown + shown')}`,
    ]);
  });

  test('a long name and a long value are cut short', () => {
    const name = 'profile'.repeat(8);
    const [reported] = lint(
      `${HEAD}const ${name} = computed(async () => 1);
export const save = action(async () => {
  ${name}.optimistic(${name}() + ${"'one more word' + ".repeat(6)}1);
});
`,
    );
    expect(reported).toContain(
      '`profileprofileprofilepr….optimistic()` is worked out from `profileprofileprofilepr…()`',
    );
    expect(reported).toMatch(/\.optimistic\(\(shown\) => shown \+ 'one more word' \+ [^`]*…\)`\.$/);
  });
});

describe('THANE430: what it leaves alone', () => {
  test('the function of the value it covers', () => {
    expect(lint(saving('likes.optimistic((shown) => (shown ?? 0) + 1);'))).toEqual([]);
    expect(lint(saving('cart.optimistic((rows) => [...rows, n], { key: n });'))).toEqual([]);
  });

  test('a value that reads another signal, or what the computed says of its state', () => {
    expect(lint(saving('likes.optimistic(id() + n);'))).toEqual([]);
    expect(lint(saving('likes.optimistic(likes.loading() ? 0 : n);'))).toEqual([]);
    expect(lint(saving('likes.optimistic(cart()?.length ?? 0);'))).toEqual([]);
  });

  test('a read of the computed beside the optimistic value, and not in it', () => {
    expect(
      lint(saving('const before = likes();\n  likes.optimistic((shown) => (shown ?? 0) + 1);\n  log(before);')),
    ).toEqual([]);
  });

  test('a parameter with the name of the computed, and an `optimistic` of what is no async computed', () => {
    expect(lint(saving('[1].forEach((likes) => likes);\n  likes.optimistic((likes) => likes + 1);'))).toEqual([]);
    expect(
      lint(
        `${HEAD}const plain = computed(() => 1);\nconst cache = { optimistic: (n: number) => n };\n` +
          'cache.optimistic(plain());\nplain.optimistic(plain());\n',
      ),
    ).toEqual([]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// A build, with the type check
// ─────────────────────────────────────────────────────────────────────────────

const STORE = `import { computed } from 'thane';
export const store = { likes: computed(async () => Promise.resolve(1)) };
`;

const MAIN = (body: string): string => `import { action, defineComponent, html, when } from 'thane';
import { store } from './store.js';

const like = action(async () => {
  ${body}
  await Promise.resolve();
});

export const App = defineComponent(() => html\`
  <button @click=\${like()}>\${store.likes()}</button>
  \${when(store.likes.error() ?? like.error(), html\`<p>Failed</p>\`)}
\`);
`;

describe('THANE430 in a build', () => {
  test("a store's async computed is known by its type", async () => {
    expect(
      await checkFiles({
        'src/main.ts': MAIN('store.likes.optimistic((store.likes() ?? 0) + 1);'),
        'src/store.ts': STORE,
      }),
    ).toBe(
      [
        'src/main.ts:5:3 - error THANE430: `store.likes.optimistic()` is worked out from `store.likes()`, and covers any value that loads before the save ends.',
        '  fix: Give it a function of the value it covers: `store.likes.optimistic((shown) => (shown ?? 0) + 1)`.',
        '  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane430',
      ].join('\n'),
    );
  }, 60_000);

  test('the function form builds', async () => {
    expect(
      await checkFiles({
        'src/main.ts': MAIN('store.likes.optimistic((shown) => (shown ?? 0) + 1);'),
        'src/store.ts': STORE,
      }),
    ).toBe('');
  }, 60_000);
});
