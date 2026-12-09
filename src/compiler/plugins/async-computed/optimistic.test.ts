/**
 * `user.optimistic(next)` as the build compiles it (optimistic.ts): what it becomes in the function of an action,
 * that the compiled function and the runtime's action do together what the docs say, where it is refused
 * (THANE425), and what the type check adds (a computed from another file). The runtime's own tests are
 * src/runtime/action.test.ts, and the browser's e2e/tests/findings.spec.ts.
 */
import { describe, expect, test } from 'bun:test';
import ts from 'typescript';
import { __opt, action } from '../../../runtime/action.js';
import { __ac } from '../../../runtime/async-computed.js';
import { computed, signal } from '../../../runtime/signal.js';
import { ErrorCode, TemplateError } from '../../errors.js';
import { PROD_BUILD, buildAndReadJs } from '../../testing/build-project.js';
import { checkFiles } from '../../testing/examples.js';
import { applyEdits } from '../../utils/source-editor.js';
import { asyncComputedEdits } from './async-computed.js';
import { MAY_HOLD_OPTIMISTIC, optimisticEdits } from './optimistic.js';

const IMPORT = "import { action, computed, signal } from 'thane';\n";
const RUNTIME = "\nimport { __opt } from 'thane/runtime';\n";

const parse = (source: string): ts.SourceFile => ts.createSourceFile('store.ts', source, ts.ScriptTarget.Latest, true);

/** A module as the transform leaves it */
const compile = (source: string): string => applyEdits(source, optimisticEdits(parse(source), 'store.ts'));

/** What the transform makes of the statements of a module that imports `action` */
const compiled = (statements: string): string => {
  const out = compile(IMPORT + statements);
  if (out === IMPORT + statements) return statements;
  expect(out.startsWith(IMPORT)).toBe(true);
  expect(out.endsWith(RUNTIME)).toBe(true);
  return out.slice(IMPORT.length, -RUNTIME.length);
};

/** The error the transform refuses a module with */
const refusal = (source: string): TemplateError => {
  try {
    compile(source);
  } catch (error) {
    if (error instanceof TemplateError) return error;
    throw error;
  }
  throw new Error('The module compiled');
};

/** Every promise that is settled has run what waits for it */
const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 5));

/**
 * Runs the statements of a module as the build would: compiled by both transforms, with the runtime's names and
 * `scope`'s. Returns the values of `names`.
 */
const run = <T extends Record<string, unknown>>(
  statements: string,
  names: string[],
  scope: Record<string, unknown> = {},
): T => {
  const source = IMPORT + statements;
  const file = parse(source);
  const out = applyEdits(source, [...asyncComputedEdits(file, 'store.ts'), ...optimisticEdits(file, 'store.ts')]);
  const body = out
    .split('\n')
    .filter((line) => !line.startsWith('import '))
    .join('\n');
  const js = ts.transpileModule(body, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const given = { action, computed, signal, __ac, __opt, ...scope };
  return new Function(...Object.keys(given), `${js}\nreturn { ${names.join(', ')} };`)(...Object.values(given)) as T;
};

describe('what optimistic() becomes in the function of an action', () => {
  test('a call of the action call’s own function, which the action’s function takes where it starts', () => {
    expect(
      compiled(`const user = computed(async () => api.user());
const rename = action(async (name: string) => {
  user.optimistic((u) => ({ ...u, name }));
  await api.rename(name);
});`),
    ).toBe(`const user = computed(async () => api.user());
const rename = action(async (name: string) => { const _o = __opt();
  _o(user, (u) => ({ ...u, name }));
  await api.rename(name);
});`);
  });

  test('a body that is an expression becomes a block that returns it', () => {
    expect(
      compiled(`const user = computed(async () => api.user());
const rename = action(async (name: string) => user.optimistic(name));`),
    ).toBe(`const user = computed(async () => api.user());
const rename = action(async (name: string) => { const _o = __opt(); return _o(user, name); });`);
  });

  test('every one of the function, after an await and in a function written inside it, with one taking', () => {
    expect(
      compiled(`const list = computed(async () => api.list());
const addAll = action(async function (items: string[]) {
  list.optimistic((all) => [...all, items[0]!]);
  await api.add(items);
  items.slice(1).forEach((item) => list.optimistic((all) => [...all, item]));
});`),
    ).toBe(`const list = computed(async () => api.list());
const addAll = action(async function (items: string[]) { const _o = __opt();
  _o(list, (all) => [...all, items[0]!]);
  await api.add(items);
  items.slice(1).forEach((item) => _o(list, (all) => [...all, item]));
});`);
  });

  test('an action written inside another takes its own', () => {
    expect(
      compiled(`const list = computed(async () => api.list());
const outer = action(async () => {
  list.optimistic(['outer']);
  const inner = action(async () => {
    list.optimistic(['inner']);
  });
  await inner();
});`),
    ).toBe(`const list = computed(async () => api.list());
const outer = action(async () => { const _o = __opt();
  _o(list, ['outer']);
  const inner = action(async () => { const _o = __opt();
    _o(list, ['inner']);
  });
  await inner();
});`);
  });

  test('a computed that may be missing is given as it is, and one without a value is a call without one', () => {
    expect(
      compiled('const save = action(async () => {\n  props.user?.optimistic(next);\n  store.list.optimistic();\n});'),
    ).toBe('const save = action(async () => { const _o = __opt();\n  _o(props.user, next);\n  _o(store.list);\n});');
  });

  test('the name it takes is one the file does not write', () => {
    expect(
      compiled(`const _o = 1;
const user = computed(async () => api.user());
const rename = action(async (name: string) => {
  user.optimistic(name);
});`),
    ).toContain('{ const _o1 = __opt();\n  _o1(user, name);');
  });

  test('both transforms edit one file: an async computed and the action that writes over it', () => {
    const source = `${IMPORT}const user = computed(async () => (await api.user()).name);
const rename = action(async (name: string) => user.optimistic(name));
`;
    const file = parse(source);
    const out = applyEdits(source, [...asyncComputedEdits(file, 'store.ts'), ...optimisticEdits(file, 'store.ts')]);
    expect(out)
      .toBe(`${IMPORT}const user = __ac((_r) => async () => { try { return (_r.a(await _r.p( api.user()))).name; } finally { _r.p(); } });
const rename = action(async (name: string) => { const _o = __opt(); return _o(user, name); });

import { __opt } from 'thane/runtime';

import { __ac } from 'thane/runtime';
`);
  });
});

describe('what the transform leaves alone', () => {
  test('a file without an optimistic() is not parsed for one', () => {
    expect(MAY_HOLD_OPTIMISTIC.test('const optimistic = true; user.reload();')).toBe(false);
    expect(MAY_HOLD_OPTIMISTIC.test('user.optimistic(next)')).toBe(true);
    expect(MAY_HOLD_OPTIMISTIC.test('user\n  .optimistic (next)')).toBe(true);
    expect(MAY_HOLD_OPTIMISTIC.test('user?.optimistic?.(next)')).toBe(true);
  });

  test('an action without one, and a function named optimistic', () => {
    const statements = `const save = action(async (title: string) => {
  await api.save(title);
});
const optimistic = (next: string) => next;
optimistic('a');`;
    expect(compiled(statements)).toBe(statements);
  });

  test('outside an action, the optimistic() of what the file does not declare as an async computed', () => {
    const statements =
      'const cache = { optimistic: (next: string) => next };\ncache.optimistic("a");\nother.optimistic(1);';
    expect(compiled(statements)).toBe(statements);
  });

  test('a file that does not import action from thane has no action', () => {
    const source = `import { action } from './my-actions.js';
const save = action(async () => {
  cache.optimistic('a');
});
`;
    expect(compile(source)).toBe(source);
  });
});

describe('an optimistic value outside the function of an action is refused (THANE425)', () => {
  const USER = 'const user = computed(async () => api.user());\n';

  test('at the top of a module, with its place and what to write', () => {
    const error = refusal(`${IMPORT}${USER}user.optimistic('Ada');\n`);
    expect(error.code).toBe(ErrorCode.OPTIMISTIC_OUTSIDE_ACTION);
    expect(error.problem).toBe(
      '`user.optimistic()` is not written in the function of an action, and an optimistic value belongs to the action that saves it.',
    );
    expect(error.fix).toBe(
      'Call it in the function given to `action()`: `const save = action(async () => { user.optimistic(…); await … });`.',
    );
    expect(error.toDiagnostic('store.ts').location).toMatchObject({ file: 'store.ts', line: 3, column: 6 });
  });

  test('in a function that is not an action’s: a handler, a helper an action calls, a function given by name', () => {
    expect(refusal(`${IMPORT}${USER}const onClick = () => user.optimistic('Ada');\n`).code).toBe(
      ErrorCode.OPTIMISTIC_OUTSIDE_ACTION,
    );
    expect(
      refusal(
        `${IMPORT}${USER}const show = (name: string) => user.optimistic(name);\nconst rename = action(async (name: string) => show(name));\n`,
      ).code,
    ).toBe(ErrorCode.OPTIMISTIC_OUTSIDE_ACTION);
    expect(
      refusal(
        `${IMPORT}${USER}async function rename(name: string) {\n  user.optimistic(name);\n}\nconst save = action(rename);\n`,
      ).code,
    ).toBe(ErrorCode.OPTIMISTIC_OUTSIDE_ACTION);
  });

  test('in a file that has no action at all', () => {
    const error = refusal(
      `import { computed } from 'thane';\n${USER}export const guess = (name: string) => user.optimistic(name);\n`,
    );
    expect(error.code).toBe(ErrorCode.OPTIMISTIC_OUTSIDE_ACTION);
  });

  test('a long expression is cut short in the message', () => {
    const error = refusal(
      `${IMPORT}const theProfileOfTheAccountThatIsSignedInRightNow = computed(async () => 1);\ntheProfileOfTheAccountThatIsSignedInRightNow.optimistic(2);\n`,
    );
    expect(error.problem).toStartWith('`theProfileOfTheAccountThatIsSignedInRightNow…` is not written');
    expect(error.problem.length).toBeLessThanOrEqual(160);
  });
});

describe('the compiled function and the runtime together', () => {
  /** A request the test answers: `api.calls` has one for each call, in order */
  const api = () => {
    const calls: { resolve: (value: unknown) => void; reject: (thrown: unknown) => void }[] = [];
    const request = (): Promise<unknown> => new Promise((resolve, reject) => calls.push({ resolve, reject }));
    return { calls, request };
  };

  test('the value is shown at once, and the reloaded one takes its place when the action has returned', async () => {
    const { calls, request } = api();
    const { name, rename } = run<{
      name: { (): string | undefined; loading: () => boolean };
      rename: { (next: string): Promise<boolean>; pending: () => boolean };
    }>(
      `const name = computed(async () => (await request()) as string);
const rename = action(async (next: string) => {
  name.optimistic(next);
  await request();
});`,
      ['name', 'rename'],
      { request },
    );
    const shown: unknown[] = [];
    (name as unknown as { subscribe: (callback: (value: unknown) => void) => void }).subscribe((value) =>
      shown.push(value),
    );
    calls[0]!.resolve('Ada');
    await settled();

    const call = rename('Grace');
    expect(name()).toBe('Grace');
    expect(rename.pending()).toBe(true);
    calls[1]!.resolve(undefined);
    expect(await call).toBe(true);
    expect(name()).toBe('Grace');
    expect(name.loading()).toBe(true);
    calls[2]!.resolve('Grace Hopper');
    await settled();
    expect(shown).toEqual([undefined, 'Ada', 'Grace', 'Grace Hopper']);
  });

  test('a value given after an await belongs to its call: the call that throws takes it away', async () => {
    const { calls, request } = api();
    const { list, add } = run<{
      list: () => string[] | undefined;
      add: { (item: string): Promise<boolean>; error: () => unknown };
    }>(
      `const list = computed(async () => (await request()) as string[]);
const add = action(async (item: string) => {
  await request();
  list.optimistic((items) => [...items, item]);
  await request();
});`,
      ['list', 'add'],
      { request },
    );
    list();
    calls[0]!.resolve(['a']);
    await settled();

    const first = add('b');
    const second = add('c');
    calls[1]!.resolve(undefined);
    calls[2]!.resolve(undefined);
    await settled();
    expect(list()).toEqual(['a', 'b', 'c']);

    calls[3]!.reject(new Error('no b'));
    expect(await first).toBe(false);
    expect(list()).toEqual(['a', 'c']);
    expect((add.error() as Error).message).toBe('no b');

    calls[4]!.resolve(undefined);
    expect(await second).toBe(true);
    calls[5]!.resolve(['a', 'C']);
    await settled();
    expect(list()).toEqual(['a', 'C']);
  });
});

describe('with the build’s type check', () => {
  const STORE = `import { action, computed, signal } from 'thane';

export const id = signal(1);
export const user = computed(async (signal) => {
  const response = await fetch('/api/users/' + id(), { signal });
  return (await response.json()) as { id: number; name: string };
});
export const rename = action(async (name: string) => {
  user.optimistic((current) => ({ ...current, name }));
  await fetch('/api/users/' + id(), { method: 'PUT', body: name });
});
`;
  const MAIN = `import { action, defineComponent, html, mount, when } from 'thane';
import { rename, user } from './store.js';

const cache = { optimistic: (next: string) => next.length };
const clear = action(async () => {
  user.optimistic({ id: 0, name: '' });
  cache.optimistic('kept as it is');
  await rename('');
});

export const App = defineComponent(() => html\`
  <p class:busy=\${rename.pending()}>\${user()?.name ?? 'nobody'}</p>
  <button @click=\${rename('Ada')} disabled=\${clear.pending()}>Rename</button>
  <button @click=\${clear()}>Clear</button>
  \${when(rename.error() ?? clear.error() ?? user.error(), html\`<p>Could not save</p>\`)}
\`);
mount(App);
`;

  test('a computed of another file is known by its type, and anything else with an optimistic() is left alone', async () => {
    const js = await buildAndReadJs(MAIN, { extraFiles: { 'src/store.ts': STORE }, config: { strictTypeCheck: true } });
    expect(js).toContain('const _o = __opt();');
    expect(js).toContain('_o(user, (current) => ({ ...current, name }))');
    expect(js).toContain('_o(user, { id: 0, name: "" })');
    expect(js).toContain('cache.optimistic("kept as it is")');
    // The template follows the action's two signals
    expect(js).toContain('rename.pending.subscribe(');
    expect(js).toContain('clear.pending.subscribe(');
    expect(js).toContain('rename.error');
  }, 60000);

  test('the app passes the check', async () => {
    expect(await checkFiles({ 'src/main.ts': MAIN, 'src/store.ts': STORE })).toBe('');
  }, 60000);

  test('an optimistic() outside an action fails the build, with its place in the file', async () => {
    const main = MAIN.replace(
      'mount(App);',
      "export const guess = () => user.optimistic({ id: 1, name: 'Ada' });\nmount(App);",
    );
    expect(await checkFiles({ 'src/main.ts': main, 'src/store.ts': STORE })).toBe(
      [
        'src/main.ts:17:33 - error THANE425: `user.optimistic()` is not written in the function of an action, and an optimistic value belongs to the action that saves it.',
        '  fix: Call it in the function given to `action()`: `const save = action(async () => { user.optimistic(…); await … });`.',
        '  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane425',
      ].join('\n'),
    );
  }, 60000);

  test('a wrong value is a type error, as the value of any call is', async () => {
    const store = STORE.replace('({ ...current, name })', '({ ...current, name: 1 })');
    expect(await checkFiles({ 'src/main.ts': MAIN, 'src/store.ts': store })).toContain('src/store.ts:9:');
  }, 60000);

  test('a production build of an app without an action holds none of its runtime', async () => {
    const without = await buildAndReadJs(
      "import { computed, defineComponent, html, mount, signal } from 'thane';\n" +
        'const n = signal(1);\nconst double = computed(async () => (await Promise.resolve(n())) * 2);\n' +
        "export const App = defineComponent(() => html`<p>${double() ?? 0} ${String(double.error() ?? '')}</p>`);\nmount(App);\n",
      { config: PROD_BUILD },
    );
    expect(without).not.toContain('An action failed');
    expect(without).not.toContain('reduce(');

    const withOne = await buildAndReadJs(
      "import { action, computed, defineComponent, html, mount, signal } from 'thane';\n" +
        'const n = signal(1);\nconst double = computed(async () => (await Promise.resolve(n())) * 2);\n' +
        'const bump = action(async () => {\n  double.optimistic((d) => d + 2);\n  await Promise.resolve();\n});\n' +
        'export const App = defineComponent(\n' +
        "  () => html`<p @click=${bump()}>${double() ?? 0} ${String(double.error() ?? bump.error() ?? '')}</p>`,\n" +
        ');\nmount(App);\n',
      { config: PROD_BUILD },
    );
    expect(withOne).toContain('An action failed');
    expect(withOne).toContain('reduce(');
    // The development check is not in a production build
    expect(withOne).not.toContain('ran after its action had ended');
  }, 60000);
});
