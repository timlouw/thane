/**
 * THANE418 (no-write-in-computed): a signal written in the function a `computed()` is given.
 *
 * The first part runs the rule on syntax alone, which is what it has for the signals a file declares. The second
 * runs it on a project the build's type check has read, where a store's signal and a signal prop are known. A
 * whole build that fails on the rule is in src/compiler/findings.test.ts, and the write a development build
 * reports as it runs (one a function the computed calls makes) in src/runtime/signal.test.ts.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import ts from 'typescript';
import { ErrorCode } from '../../errors.js';
import {
  createTempProject,
  removeTempProject,
  typeCheckProject,
  type TempProject,
} from '../../testing/build-project.js';
import { UNTYPED, type CalleeKinds } from '../../utils/callee-kinds.js';
import { noWriteInComputed } from './rules/index.js';

/** What the rule reports for a source: each diagnostic as its two sentences */
const lint = (source: string, path = 'test.ts', types: CalleeKinds = UNTYPED): string[] => {
  const sourceFile = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const diagnostics = noWriteInComputed.check(sourceFile, path, types);
  for (const diagnostic of diagnostics) {
    expect(diagnostic.code).toBe(ErrorCode.NO_WRITE_IN_COMPUTED);
    expect(diagnostic.severity).toBe('error');
  }
  return diagnostics.map((diagnostic) => `${diagnostic.message} ${diagnostic.fix}`);
};

/** A module with one component: `setup` is the lines of its setup, `before` those of the module */
const component = (setup: string, before = ''): string => `
import { defineComponent, signal, computed, effect, html } from 'thane';
const theme = signal('light');
${before}
export const App = defineComponent(() => {
  const n = signal(1);
  const other = signal(0);
  const items = signal([{ id: 1 }]);
  ${setup}
  return html\`<p>\${n()}</p>\`;
});
`;

const FIX = (name: string): string =>
  `Make \`${name}\` a \`computed\`, or a \`linked()\` signal when a handler writes it too, or write it where the change is made.`;

describe('THANE418: a signal written in a computed', () => {
  test('a write in the function a computed is given', () => {
    expect(lint(component('const dbl = computed(() => { other(n() + 1); return n() * 2; });'))).toEqual([
      '`other(n() + 1)` writes a signal inside the computed `dbl`, which only works out its value. ' + FIX('other'),
    ]);
  });

  test('a write in an expression body, and in a function expression', () => {
    expect(
      lint(
        component('const a = computed(() => other(n()) + 1); const b = computed(function () { return other(2); });'),
      ),
    ).toEqual([
      '`other(n())` writes a signal inside the computed `a`, which only works out its value. ' + FIX('other'),
      '`other(2)` writes a signal inside the computed `b`, which only works out its value. ' + FIX('other'),
    ]);
  });

  test("a signal of the module, written in a component's computed", () => {
    expect(lint(component("const mode = computed(() => (n() > 1 ? theme('dark') : theme('light')));"))).toEqual([
      "`theme('dark')` writes a signal inside the computed `mode`, which only works out its value. " + FIX('theme'),
      "`theme('light')` writes a signal inside the computed `mode`, which only works out its value. " + FIX('theme'),
    ]);
  });

  test('a write in a callback the function runs, in a branch and in a loop', () => {
    expect(
      lint(
        component(
          `const seen = computed(() => {
             items().forEach((item) => other(item.id));
             if (n() > 1) other(0);
             for (const item of items()) other(item.id + 1);
             return items().length;
           });`,
        ),
      ),
    ).toEqual([
      '`other(item.id)` writes a signal inside the computed `seen`, which only works out its value. ' + FIX('other'),
      '`other(0)` writes a signal inside the computed `seen`, which only works out its value. ' + FIX('other'),
      '`other(item.id + 1)` writes a signal inside the computed `seen`, which only works out its value. ' +
        FIX('other'),
    ]);
  });

  test('a computed inside a computed is reported once, as the one the write is in', () => {
    expect(
      lint(
        component(
          `const outer = computed(() => {
             const inner = computed(() => { other(1); return n(); });
             return inner() + 1;
           });`,
        ),
      ),
    ).toEqual([
      '`other(1)` writes a signal inside the computed `inner`, which only works out its value. ' + FIX('other'),
    ]);
  });

  test('a computed an object holds is named by its key, and one without a name is not named', () => {
    expect(
      lint(component('const cart = { total: computed(() => other(3)) }; const list = [computed(() => other(4))];')),
    ).toEqual([
      '`other(3)` writes a signal inside the computed `total`, which only works out its value. ' + FIX('other'),
      '`other(4)` writes a signal inside a computed, which only works out its value. ' + FIX('other'),
    ]);
  });

  test('a long write is quoted cut short', () => {
    const [reported] = lint(
      component('const sum = computed(() => other(items().reduce((total, item) => total + item.id, 0)));'),
    );
    expect(reported).toStartWith('`other(items().reduce((total, item) => t…` writes a signal inside the computed');
  });

  test('an excerpt without imports: `signal()` and `computed()` are known by their names', () => {
    expect(lint('const a = signal(0);\nconst b = computed(() => a(1));\n')).toEqual([
      '`a(1)` writes a signal inside the computed `b`, which only works out its value. ' + FIX('a'),
    ]);
  });

  test('the function of a linked signal is held to the same, and the message names it for what it is', () => {
    expect(
      lint(
        component(
          `const draft = linked(() => { other(n()); return n(); });
           const fields = { name: linked(() => other(5)) };
           const list = [linked(() => other(6))];`,
        ),
      ),
    ).toEqual([
      '`other(n())` writes a signal inside the linked signal `draft`, which only works out its value. ' + FIX('other'),
      '`other(5)` writes a signal inside the linked signal `name`, which only works out its value. ' + FIX('other'),
      '`other(6)` writes a signal inside a linked signal, which only works out its value. ' + FIX('other'),
    ]);
  });

  test('a linked signal is a signal: a write to one in a computed is reported, and a write to one elsewhere is not', () => {
    expect(
      lint(
        component(
          `const draft = linked(() => n());
           const bad = computed(() => draft(n() + 1));
           const reset = () => draft(0);
           effect(() => { draft(n()); });`,
        ),
      ),
    ).toEqual([
      '`draft(n() + 1)` writes a signal inside the computed `bad`, which only works out its value. ' + FIX('draft'),
    ]);
  });
});

/** What is reported for a call of `fn`, a function of the file that writes `signal`, in `where` */
const CALLED = (fn: string, signal: string, where: string): string =>
  `\`${fn}()\` writes \`${signal}\` inside ${where}, which only works out its value. ${FIX(signal)}`;

describe('THANE418: a function of the file that writes, called in a computed', () => {
  test('an arrow held by a `const`, and a function declaration', () => {
    expect(
      lint(
        component(
          'const bump = () => n(n() + 1); const x = computed(() => bump());\n' +
            '  function mark(id: number) { if (id > 0) other(id); return id; }\n' +
            '  const y = computed(() => items().map((item) => mark(item.id)));',
        ),
      ),
    ).toEqual([CALLED('bump', 'n', 'the computed `x`'), CALLED('mark', 'other', 'the computed `y`')]);
  });

  test('a function of the module, a write in a callback the function runs, and a linked signal', () => {
    expect(
      lint(
        component(
          'const all = linked(() => { reset(); return n(); });',
          'const reset = () => { [1].forEach((id) => theme(String(id))); };',
        ).replace('effect, html', 'effect, html, linked'),
      ),
    ).toEqual([CALLED('reset', 'theme', 'the linked signal `all`')]);
  });

  describe('near misses, which build', () => {
    const clean = (setup: string, before = ''): void => expect(lint(component(setup, before))).toEqual([]);

    test('a function that only reads, and one whose write is in a function it makes or schedules', () => {
      clean('const read = () => n() + 1; const x = computed(() => read());');
      clean('const later = () => () => n(1); const x = computed(() => later());');
      clean('const soon = () => setTimeout(() => n(1), 0); const x = computed(() => { soon(); return n(); });');
    });

    test('one call deep: a function that calls a function that writes', () => {
      clean('const bump = () => n(n() + 1); const go = () => bump(); const x = computed(() => go());');
    });

    test('an async function, a `let` that may hold another, a parameter, and an import', () => {
      clean('const save = async () => { n(1); }; const x = computed(() => { void save(); return n(); });');
      clean('let bump = () => n(1); bump = () => 0; const x = computed(() => bump());');
      clean('const x = computed(() => [() => n(1)].map((bump) => bump()));');
      clean('const x = computed(() => bump());', "import { bump } from './bump.js';");
    });

    test('a function that writes, called outside a computed, or in a function the computed makes', () => {
      clean('const bump = () => n(n() + 1); effect(() => bump()); bump();');
      clean('const bump = () => n(n() + 1); const x = computed(() => ({ click: () => bump() }));');
    });
  });
});

describe('THANE418: what is not a write in a computed', () => {
  const clean = (setup: string, before = ''): void => expect(lint(component(setup, before))).toEqual([]);

  test('a computed that reads, and a write in an effect, a handler or the setup', () => {
    clean('const dbl = computed(() => n() * 2 + other());');
    clean('effect(() => { other(n() + 1); });');
    clean('const pick = () => other(1); other(2);');
  });

  test('a function the computed makes and hands on writes when it is called', () => {
    clean('const model = computed(() => ({ label: n(), pick: () => other(n()) }));');
    clean('const pick = computed(() => (id: number) => other(id));');
  });

  test('a call with an argument of what is not a signal', () => {
    clean('const format = (value: number) => String(value); const text = computed(() => format(n()));');
    clean('const text = computed(() => items().map((item) => String(item.id)).join(", "));');
  });

  test("a parameter, and a variable of the function, with a signal's name", () => {
    clean('const text = computed(() => [String].map((other) => other(n())));');
    clean('const text = computed(() => { const other = (value: number) => value; return other(n()); });');
  });

  test("a computed called with an argument is the other rule's (THANE419)", () => {
    clean('const dbl = computed(() => n() * 2); const more = computed(() => (dbl as any)(5));');
  });

  test('a function with the name `computed` that a member holds', () => {
    clean('const lab = { computed: (fn: () => number) => fn() }; lab.computed(() => other(1));');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// With the build's type check
// ─────────────────────────────────────────────────────────────────────────────

const STORE = `import { signal, computed } from 'thane';
export const user = signal({ name: 'Ada' });
export const cart = { total: computed(() => 3), count: signal(0) };
export const log = (text: string): string => text;
`;

const HEAD = `import { defineComponent, signal, computed, html, type Signal } from 'thane';
import { user, cart, log } from './store.js';
`;

const FILES: Record<string, string> = {
  'src/store.ts': STORE,
  // A store's signal, a member that is one, and a plain function of the store
  'src/stored.ts': `${HEAD}
export const Stored = defineComponent(() => {
  const n = signal(1);
  const name = computed(() => {
    user({ name: 'Bo' });
    cart.count(n());
    return log(user().name);
  });
  return html\`<p>\${name()}</p>\`;
});
`,
  // A prop that is a signal, and a prop that is a function
  'src/taken.ts': `${HEAD}
export const Taken = defineComponent<{ count: Signal<number>; onPick: (id: number) => number }>(({ props }) => {
  const next = computed(() => props.count(props.count() + 1));
  const picked = computed(() => props.onPick(props.count()));
  return html\`<p>\${next()} \${picked()}</p>\`;
});
`,
  // What the type check has no word for is read by its declaration
  'src/loose.ts': `${HEAD}
export const Loose = defineComponent(() => {
  const loose: any = signal(0);
  const other: any = (value: number) => value;
  const sum = computed(() => loose(1) + other(2));
  return html\`<p>\${sum()}</p>\`;
});
`,
};

let project: TempProject;
let types: CalleeKinds;
let endBuild: () => void;

const lintFile = (file: string): string[] => lint(FILES[`src/${file}`]!, join(project.srcDir, file), types);

beforeAll(async () => {
  const { 'src/store.ts': _store, ...sources } = FILES;
  project = await createTempProject("import './stored.js';\nimport './taken.js';\nimport './loose.js';\n", {
    'src/store.ts': STORE,
    ...sources,
  });
  const checked = await typeCheckProject(project);
  types = checked.types;
  endBuild = checked.end;
  // The fixtures have no type error: the check prints only the line that says it runs
  expect(checked.printed.slice(1)).toEqual([]);
}, 60000);

afterAll(async () => {
  endBuild?.();
  await removeTempProject(project);
});

describe('THANE418 with the type check', () => {
  test("a store's signal and a member that is one; a plain function of the store is not a write", () => {
    expect(lintFile('stored.ts')).toEqual([
      "`user({ name: 'Bo' })` writes a signal inside the computed `name`, which only works out its value. " +
        FIX('user'),
      '`cart.count(n())` writes a signal inside the computed `name`, which only works out its value. ' +
        FIX('cart.count'),
    ]);
  });

  test('a prop that is a signal; a prop that is a function is not a write', () => {
    expect(lintFile('taken.ts')).toEqual([
      '`props.count(props.count() + 1)` writes a signal inside the computed `next`, which only works out its value. ' +
        FIX('props.count'),
    ]);
  });

  test('a name typed `any` is read by its declaration', () => {
    expect(lintFile('loose.ts')).toEqual([
      '`loose(1)` writes a signal inside the computed `sum`, which only works out its value. ' + FIX('loose'),
    ]);
  });
});
