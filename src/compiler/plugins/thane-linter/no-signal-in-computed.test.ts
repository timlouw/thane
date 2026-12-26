/**
 * THANE432 (no-signal-in-computed): a signal, a computed, a linked signal or an effect made in the function of a
 * sync computed or a linked signal, which is made again whenever the computed runs again.
 *
 * The rule reads syntax alone. A whole build that the rule stops, and the lost write it stands for, are at the end.
 */
import { describe, expect, test } from 'bun:test';
import { parse } from '../../typescript.js';
import { ErrorCode } from '../../errors.js';
import { computed, signal } from '../../../runtime/signal.js';
import { checkFiles } from '../../testing/examples.js';
import { noSignalInComputed } from './rules/no-signal-in-computed.js';

/** What the rule reports for a source: each diagnostic as its line and its two sentences */
const lint = (source: string): string[] => {
  const sourceFile = parse('test.ts', source);
  const diagnostics = noSignalInComputed.check(sourceFile, 'test.ts');
  for (const diagnostic of diagnostics) {
    expect(diagnostic.code).toBe(ErrorCode.NO_SIGNAL_IN_COMPUTED);
    expect(diagnostic.severity).toBe('error');
  }
  return diagnostics.map((diagnostic) => `${diagnostic.location?.line}: ${diagnostic.message} ${diagnostic.fix}`);
};

const FIX =
  'Make it once, in the setup or the store, or in the function of an async computed, which runs once for each load.';
const LOST = 'each run makes it anew, and what was written to it is lost.';
const MORE = 'each run makes one more, and the ones before are not disposed.';

/** A module that imports what it uses from thane, then `lines` */
const module = (lines: string): string =>
  `import { computed, effect, linked, signal } from 'thane';\nconst items = signal([{ id: 1, done: false }]);\n${lines}\n`;

describe('THANE432: what a computed makes', () => {
  test('a signal made for each row in a callback the computed runs', () => {
    expect(lint(module('const rows = computed(() => items().map((item) => signal(item)));'))).toEqual([
      `3: \`signal(item)\` makes a signal inside the computed \`rows\`: ${LOST} ${FIX}`,
    ]);
  });

  test('a computed, a linked signal and an effect in the body, and in a linked signal or a computed with no name', () => {
    expect(
      lint(
        module(`const view = computed(() => {
  const count = computed(() => items().length);
  const draft = linked(() => items()[0]);
  effect(() => console.log(items()));
  return { count, draft };
});
const list = [linked(() => signal(items().length))];`),
      ),
    ).toEqual([
      `4: \`computed(() => items().…\` makes a computed inside the computed \`view\`: ${MORE} ${FIX}`,
      `5: \`linked(() => items()[0])\` makes a linked signal inside the computed \`view\`: ${LOST} ${FIX}`,
      `6: \`effect(() => console.lo…\` makes an effect inside the computed \`view\`: ${MORE} ${FIX}`,
      `9: \`signal(items().length)\` makes a signal inside a linked signal: ${LOST} ${FIX}`,
    ]);
  });

  test('a computed made in a computed is reported once, and its own function is held to the same', () => {
    expect(
      lint(module('const outer = computed(() => computed(() => items().map((item) => signal(item)))());')),
    ).toEqual([
      `3: \`computed(() => items().…\` makes a computed inside the computed \`outer\`: ${MORE} ${FIX}`,
      `3: \`signal(item)\` makes a signal inside a computed: ${LOST} ${FIX}`,
    ]);
  });

  describe('near misses, which build', () => {
    test('signals made once: in the setup, in a store, or around the list', () => {
      expect(lint(module('const rows = signal(items().map((item) => signal(item)));'))).toEqual([]);
      expect(
        lint(module('const count = computed(() => items().length);\nconst draft = linked(() => count());')),
      ).toEqual([]);
    });

    test('the function of an async computed, which runs once for each load', () => {
      expect(
        lint(
          module(
            'const loaded = computed(async (abort) => (await fetch("/api", { signal: abort })).json().then((rows: number[]) => rows.map((row) => signal(row))));',
          ),
        ),
      ).toEqual([]);
    });

    test('a function the computed makes and hands on, which makes its signal when it is called', () => {
      expect(lint(module('const api = computed(() => ({ add: () => signal(items().length) }));'))).toEqual([]);
      expect(lint(module('const api = computed(() => { const make = () => signal(0); return make; });'))).toEqual([]);
    });

    test('a function the computed calls that keeps what it makes, and gives it again', () => {
      expect(
        lint(
          module(
            'const kept = new Map<number, unknown>();\nconst rowOf = (n: number) => { let row = kept.get(n); if (!row) { row = signal(n); kept.set(n, row); } return row; };\nconst rows = computed(() => items().map((item) => rowOf(item.id)));',
          ),
        ),
      ).toEqual([]);
      expect(
        lint(
          module(
            'let made: unknown;\nconst once = () => (made ??= signal(0));\nconst rows = computed(() => [items(), once()]);',
          ),
        ),
      ).toEqual([]);
    });

    test('an async function it calls, and one that hands on a function', () => {
      expect(
        lint(
          module(
            'const make = async () => signal(0);\nconst later = () => () => signal(0);\nconst rows = computed(() => [items(), make(), later()]);',
          ),
        ),
      ).toEqual([]);
    });

    test('a name of the file or a parameter that is no maker of thane', () => {
      expect(
        lint(
          "import { computed } from 'thane';\nimport { signal } from './wire.js';\nconst rows = computed(() => [1].map((n) => signal(n)));",
        ),
      ).toEqual([]);
      expect(
        lint(
          "import { computed } from 'thane';\nconst effect = (n: number) => n * 2;\nconst rows = computed(() => [1].map((n) => effect(n)));",
        ),
      ).toEqual([]);
      expect(lint(module('const rows = computed(() => [items].map((signal) => signal()));'))).toEqual([]);
    });

    test('a computed or an effect that reads a signal, without making one', () => {
      expect(
        lint(module('const rows = computed(() => items().map((item) => item.id));\neffect(() => signal);')),
      ).toEqual([]);
    });
  });

  test('today, before the rule: a write to a row signal is lost when the computed runs again', () => {
    const items = signal([1, 2]);
    const other = signal(0);
    const rows = computed(() => items().map((item) => signal(item)));
    rows()[0]!(10);
    expect(rows()[0]!()).toBe(10);
    // A notification computes it again, and the row signal is made anew
    let seen = 0;
    const off = other.subscribe(() => {
      seen = rows()[0]!();
    });
    other(1);
    off();
    expect(seen).toBe(1);
  });

  test('a build that makes a signal in a computed stops, at the call', async () => {
    const out = await checkFiles({
      'src/main.ts': `import { computed, defineComponent, html, signal } from 'thane';
export const App = defineComponent(() => {
  const items = signal([1, 2]);
  const rows = computed(() => items().map((item) => signal(item)));
  return html\`<p>\${rows().length}</p>\`;
});
`,
    });
    expect(out).toContain(
      `src/main.ts:4:53 - error THANE432: \`signal(item)\` makes a signal inside the computed \`rows\`: ${LOST}`,
    );
  });
});
