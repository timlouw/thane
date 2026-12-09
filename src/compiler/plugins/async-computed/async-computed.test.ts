/**
 * `computed(async …)` as the build compiles it (async-computed.ts): what each form becomes, that the compiled
 * function and the runtime's async computed do together what the docs say, and what the type check adds (a
 * function passed by name, one that returns a promise without `async`). The runtime's own tests are
 * src/runtime/async-computed.test.ts, and the browser's e2e/tests/findings.spec.ts.
 */
import { describe, expect, test } from 'bun:test';
import ts from 'typescript';
import { __ac } from '../../../runtime/async-computed.js';
import { computed, signal } from '../../../runtime/signal.js';
import { ErrorCode, TemplateError } from '../../errors.js';
import { PROD_BUILD, buildAndReadJs } from '../../testing/build-project.js';
import { checkFiles } from '../../testing/examples.js';
import { applyEdits } from '../../utils/source-editor.js';
import { asyncComputedEdits } from './async-computed.js';

const IMPORT = "import { computed, signal } from 'thane';\n";
const RUNTIME = "\nimport { __ac } from 'thane/runtime';\n";

/** A module as the transform leaves it */
const compile = (source: string): string => {
  const sourceFile = ts.createSourceFile('store.ts', source, ts.ScriptTarget.Latest, true);
  return applyEdits(source, asyncComputedEdits(sourceFile, 'store.ts'));
};

/** What the transform makes of the statements of a module that imports `computed` */
const compiled = (statements: string): string => {
  const out = compile(IMPORT + statements);
  if (out === IMPORT + statements) return statements;
  expect(out.startsWith(IMPORT)).toBe(true);
  expect(out.endsWith(RUNTIME)).toBe(true);
  return out.slice(IMPORT.length, -RUNTIME.length);
};

/** The error the transform refuses a module with */
const refusal = (statements: string): TemplateError => {
  try {
    compile(IMPORT + statements);
  } catch (error) {
    if (error instanceof TemplateError) return error;
    throw error;
  }
  throw new Error('The module compiled');
};

/** Every promise that is settled has run what waits for it */
const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 5));

/**
 * Runs the statements of a module as the build would: compiled, with the runtime's `computed`, `signal` and
 * `__ac`, and `scope`'s names. Returns the values of `names`.
 */
const run = <T extends Record<string, unknown>>(
  statements: string,
  names: string[],
  scope: Record<string, unknown> = {},
): T => {
  const out = compiled(statements);
  const js = ts.transpileModule(out, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const given = { computed, signal, __ac, ...scope };
  return new Function(...Object.keys(given), `${js}\nreturn { ${names.join(', ')} };`)(...Object.values(given)) as T;
};

describe('what computed(async …) becomes', () => {
  test('a call of the runtime, whose function takes its run: each await is wrapped, and the body ends the tracking', () => {
    expect(
      compiled(`const user = computed(async (signal) => {
  const response = await fetch(\`/api/users/\${id()}\`, { signal });
  if (!response.ok) throw new Error(response.statusText);
  return (await response.json()) as User;
});`),
    ).toBe(`const user = __ac((_r) => async (signal) => { try {
  const response = _r.a(await _r.p( fetch(\`/api/users/\${id()}\`, { signal })));
  if (!response.ok) throw new Error(response.statusText);
  return (_r.a(await _r.p( response.json()))) as User;
} finally { _r.p(); } });`);
  });

  test('a body that is an expression becomes a block that returns it', () => {
    expect(compiled('const team = computed(async () => api.team((await user.load()).teamId));')).toBe(
      'const team = __ac((_r) => async () => { try { return api.team((_r.a(await _r.p( user.load()))).teamId); } finally { _r.p(); } });',
    );
    expect(compiled('const one = computed(async () => await load());')).toBe(
      'const one = __ac((_r) => async () => { try { return _r.a(await _r.p( load())); } finally { _r.p(); } });',
    );
    expect(compiled('const pair = computed(async () => ({ a: await a(), b: await b() }));')).toBe(
      'const pair = __ac((_r) => async () => { try { return ({ a: _r.a(await _r.p( a())), b: _r.a(await _r.p( b())) }); } finally { _r.p(); } });',
    );
  });

  test('an await of an await, and one in the operand of another', () => {
    expect(compiled('const one = computed(async () => await await load());')).toBe(
      'const one = __ac((_r) => async () => { try { return _r.a(await _r.p( _r.a(await _r.p( load())))); } finally { _r.p(); } });',
    );
    expect(compiled('const body = computed(async () => (await (await fetch(url())).json()).name);')).toBe(
      'const body = __ac((_r) => async () => { try { return (_r.a(await _r.p( (_r.a(await _r.p( fetch(url())))).json()))).name; } finally { _r.p(); } });',
    );
  });

  test('a catch of the function starts with the run, and a finally is left as it is', () => {
    expect(
      compiled(`const safe = computed(async function (signal) {
  try {
    return await load(signal);
  } catch (error) {
    return fallback(error);
  } finally {
    done();
  }
});`),
    ).toBe(`const safe = __ac((_r) => async function (signal) { try {
  try {
    return _r.a(await _r.p( load(signal)));
  } catch (error) { _r.a();
    return fallback(error);
  } finally {
    done();
  }
} finally { _r.p(); } });`);
    expect(
      compiled('const quiet = computed(async () => { try { return await load(); } catch {await report();} });'),
    ).toBe(
      'const quiet = __ac((_r) => async () => { try { try { return _r.a(await _r.p( load())); } catch { _r.a();_r.a(await _r.p( report()));} } finally { _r.p(); } });',
    );
  });

  test('an await of a function inside is that function’s, and its catch too', () => {
    expect(
      compiled(`const all = computed(async () => {
  const each = await Promise.all(ids().map(async (id) => { try { return await one(id); } catch { return null; } }));
  return each;
});`),
    ).toBe(`const all = __ac((_r) => async () => { try {
  const each = _r.a(await _r.p( Promise.all(ids().map(async (id) => { try { return await one(id); } catch { return null; } }))));
  return each;
} finally { _r.p(); } });`);
  });

  test('a function without an await is one stretch: it takes no run', () => {
    expect(compiled('const list = computed(async () => api.list());')).toBe(
      'const list = __ac(() => async () => api.list());',
    );
    expect(compiled('const both = computed(async () => Promise.all([user.load(), settings.load()]));')).toBe(
      'const both = __ac(() => async () => Promise.all([user.load(), settings.load()]));',
    );
    expect(compiled('const wrapped = computed((async () => 1));')).toBe('const wrapped = __ac(() => (async () => 1));');
  });

  test('an async computed inside a function, an object and another async computed', () => {
    expect(
      compiled(`const make = (id: number) => ({ user: computed(async () => await api.user(id)) });
const outer = computed(async () => {
  const inner = computed(async () => await api.inner());
  return await inner.load();
});`),
    )
      .toBe(`const make = (id: number) => ({ user: __ac((_r) => async () => { try { return _r.a(await _r.p( api.user(id))); } finally { _r.p(); } }) });
const outer = __ac((_r) => async () => { try {
  const inner = __ac((_r) => async () => { try { return _r.a(await _r.p( api.inner())); } finally { _r.p(); } });
  return _r.a(await _r.p( inner.load()));
} finally { _r.p(); } });`);
  });

  test('the run takes a name the file does not write', () => {
    expect(compiled('const _r = 1;\nconst one = computed(async () => await load(_r));')).toBe(
      'const _r = 1;\nconst one = __ac((_r1) => async () => { try { return _r1.a(await _r1.p( load(_r))); } finally { _r1.p(); } });',
    );
    expect(compiled('const _r = 1, _r1 = 2;\nconst one = computed(async () => await load());')).toContain('(_r2) =>');
    // `_rest` and `my_r` are other names
    expect(compiled('const _rest = 1, my_r = 2;\nconst one = computed(async () => await load());')).toContain(
      '(_r) =>',
    );
  });
});

describe('what the transform leaves alone', () => {
  test('a synchronous computed, and a file without a computed', () => {
    const sync =
      'const total = computed(() => price() * count());\nconst label = computed(function () { return name(); });';
    expect(compiled(sync)).toBe(sync);
    expect(compile(sync)).toBe(sync);
    expect(
      asyncComputedEdits(ts.createSourceFile('a.ts', 'export const a = 1;', ts.ScriptTarget.Latest, true), 'a.ts'),
    ).toEqual([]);
  });

  test('a `computed` that is not thane’s', () => {
    const call = 'export const user = computed(async () => await load());';
    for (const source of [
      call,
      `import { computed } from './reactive.js';\n${call}`,
      `import type { computed } from 'thane';\n${call}`,
      `import { signal, type computed } from 'thane';\n${call}`,
      `import { signal as computed } from 'thane';\n${call}`,
    ]) {
      expect(compile(source)).toBe(source);
    }
  });

  test('without the type check, a function passed by name and one that returns a promise without `async`', () => {
    const source = 'const byName = computed(loadUser);\nconst promised = computed(() => fetch(url()));';
    expect(compiled(source)).toBe(source);
  });

  test('an async method of an object the call is given, and an async function it is not given first', () => {
    const source = 'const odd = computed(pick(async () => await load()));';
    expect(compiled(source)).toBe(source);
  });
});

describe('a stream in an async computed is refused (THANE426)', () => {
  test('`for await`, by the name of the computed and where it is written', () => {
    const error = refusal(`const prices = computed(async () => {
  let last = 0;
  for await (const price of feed(symbol())) last = price;
  return last;
});`);
    expect(error.code).toBe(ErrorCode.ASYNC_COMPUTED_STREAM);
    expect(error.problem).toBe(
      '`for await` in the async computed `prices` gives a value on each turn, and an async computed has one value for a run.',
    );
    expect(error.fix).toBe(
      'Keep the values in a `signal()`: an `effect()` opens the source and writes each one, and `onCleanup()` closes it.',
    );
    expect(error.location).toEqual({ file: 'store.ts', line: 4, column: 3 });
  });

  test('a generator', () => {
    const error = refusal('export const prices = computed(async function* () { yield 1; });');
    expect(error.code).toBe(ErrorCode.ASYNC_COMPUTED_STREAM);
    expect(error.problem).toBe(
      'The async computed `prices` is given a generator, which gives a value on each `yield`: it has one value for a run.',
    );
    expect(refusal('use(computed(async function* () { yield 1; }));').problem).toStartWith(
      'An async computed is given a generator',
    );
  });

  test('`await using`, which waits where no `await` is written', () => {
    const error = refusal(`const rows = computed(async () => {
  await using connection = await open();
  return connection.rows();
});`);
    expect(error.code).toBe(ErrorCode.ASYNC_COMPUTED_STREAM);
    expect(error.problem).toBe(
      '`await using` in the async computed `rows` waits where its block ends, which the build cannot follow.',
    );
    expect(error.fix).toBe('Declare it with `const`, and release it in a `finally` with an `await` of its own.');
  });

  test('a `for await` of a function inside is not the computed’s, and `using` without `await` is no wait', () => {
    expect(() =>
      compile(
        IMPORT +
          `const total = computed(async () => {
  using lock = hold();
  const count = async () => { let n = 0; for await (const _ of feed()) n++; return n; };
  return await count();
});`,
      ),
    ).not.toThrow();
  });
});

describe('the compiled function and the runtime together', () => {
  test('a signal read after an await is followed', async () => {
    const { user, id, region } = run<{
      user: ReturnType<typeof __ac<string>>;
      id: ReturnType<typeof signal<number>>;
      region: ReturnType<typeof signal<string>>;
    }>(
      `const id = signal(1);
const region = signal('eu');
const user = computed(async () => {
  const found = await api.user(id());
  const team = await api.team(found, region());
  return team;
});`,
      ['user', 'id', 'region'],
      {
        api: {
          user: async (id: number) => `user ${id}`,
          team: async (user: string, region: string) => `${user} in ${region}`,
        },
      },
    );
    user.subscribe(() => {}, true);
    await settled();
    expect(user()).toBe('user 1 in eu');
    region('us');
    await settled();
    expect(user()).toBe('user 1 in us');
    id(2);
    await settled();
    expect(user()).toBe('user 2 in us');
  });

  test('of two runs the newest wins: the older one stops at its await, through its catch, and its finally runs', async () => {
    const log: string[] = [];
    const answers = new Map<number, (value: string) => void>();
    const { user, id } = run<{ user: ReturnType<typeof __ac<string>>; id: ReturnType<typeof signal<number>> }>(
      `const id = signal(1);
const user = computed(async (signal) => {
  const asked = id();
  try {
    const found = await api.user(asked);
    log.push('after the await of ' + asked + (signal.aborted ? ', aborted' : ''));
    return found;
  } catch (error) {
    log.push('caught in ' + asked);
    return 'nobody';
  } finally {
    log.push('finally of ' + asked);
  }
});`,
      ['user', 'id'],
      { log, api: { user: (id: number) => new Promise<string>((resolve) => answers.set(id, resolve)) } },
    );
    user.subscribe(() => {}, true);
    id(2);
    await settled();
    answers.get(2)!('the second');
    await settled();
    answers.get(1)!('the first');
    await settled();
    expect(user()).toBe('the second');
    expect(log).toEqual(['after the await of 2', 'finally of 2', 'finally of 1']);
  });

  test('a signal read in a catch, after an await that failed, is followed', async () => {
    const { user, fallback } = run<{
      user: ReturnType<typeof __ac<string>>;
      fallback: ReturnType<typeof signal<string>>;
    }>(
      `const fallback = signal('nobody');
const user = computed(async () => {
  try {
    return await api.user();
  } catch {
    return fallback();
  }
});`,
      ['user', 'fallback'],
      { api: { user: () => Promise.reject(new Error('down')) } },
    );
    user.subscribe(() => {}, true);
    await settled();
    expect(user()).toBe('nobody');
    fallback('a guest');
    await settled();
    expect(user()).toBe('a guest');
  });

  test('one async computed reads another with `await other.load()`, and fails when it fails', async () => {
    const service = { down: false };
    const { user, team } = run<{
      user: ReturnType<typeof __ac<{ teamId: number }>>;
      team: ReturnType<typeof __ac<string>>;
    }>(
      `const user = computed(async () => {
  if (service.down) throw new Error('user is down');
  return { teamId: await api.teamOf() };
});
const team = computed(async () => 'team ' + (await user.load()).teamId);`,
      ['user', 'team'],
      { service, api: { teamOf: async () => 7 } },
    );
    team.error.subscribe(() => {}, true);
    await settled();
    expect(team()).toBe('team 7');

    service.down = true;
    user.reload();
    await settled();
    expect(String(team.error())).toBe('Error: user is down');
    expect(team()).toBe('team 7');
  });
});

describe('with the build’s type check', () => {
  const STORE = `import { computed, signal } from 'thane';

export const id = signal(1);
const loadUser = async (signal: AbortSignal): Promise<{ name: string }> => {
  const response = await fetch('/api/users/' + id(), { signal });
  return response.json();
};
export const byName = computed(loadUser);
export const promised = computed((signal) => fetch('/api/users/' + id(), { signal }));
export const inline = computed(async (signal) => (await fetch('/api/users/' + id(), { signal })).ok);
export const total = computed(() => id() * 2);
export const parsed = computed(() => JSON.parse(String(id())));
`;
  const MAIN = `import { defineComponent, html, mount } from 'thane';
import { byName, inline, parsed, promised, total } from './store.js';

export const App = defineComponent(() => html\`
  <p>\${byName()?.name ?? 'nobody'} \${promised()?.status ?? 0} \${String(inline() ?? 'unknown')} \${total()} \${String(parsed())}</p>
  <p>\${byName.loading() ? 'loading' : 'idle'} \${String(inline.error() ?? 'no error')}</p>
  <p>\${String(byName.error() ?? promised.error() ?? '')}</p>
\`);
mount(App);
`;

  test('a function passed by name and a function that returns a promise become async computeds as they are', async () => {
    const js = await buildAndReadJs(MAIN, { extraFiles: { 'src/store.ts': STORE }, config: { strictTypeCheck: true } });
    expect(js).toContain('byName = __ac(() => loadUser)');
    expect(js).toContain('promised = __ac(() => (signal2) => fetch("/api/users/" + id(), { signal: signal2 }))');
    expect(js).toContain('inline = __ac((_r) => async (signal2) => {');
    // What is no promise stays a computed: a value, and one typed `any`
    expect(js).toContain('total = computed(() => id() * 2)');
    expect(js).toContain('parsed = computed(() => JSON.parse(String(id())))');
    // The template follows each as the signal it is
    expect(js).toContain('byName.subscribe(');
    expect(js).toContain('byName.loading.subscribe(');
    expect(js).toContain('inline.error.subscribe(');
  }, 60000);

  test('the function passed by name is a warning (THANE429), and the rest passes', async () => {
    expect(await checkFiles({ 'src/main.ts': MAIN, 'src/store.ts': STORE })).toBe(
      [
        'src/store.ts:8:32 - warning THANE429: `loadUser` is given to `computed` by name, so the signals it reads after an `await` are not followed.',
        '  fix: Write its body in the call, `computed(async (signal) => …)`, where the build follows it across each `await`.',
        '  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane429',
      ].join('\n'),
    );
  }, 60000);

  test('a stream fails the build, with its place in the file', async () => {
    const store =
      STORE + 'export const feed = computed(async () => {\n  for await (const next of [1]) return next;\n});\n';
    expect(await checkFiles({ 'src/main.ts': MAIN, 'src/store.ts': store })).toContain(
      'src/store.ts:14:3 - error THANE426: `for await` in the async computed `feed` gives a value on each turn',
    );
  }, 60000);

  test('a production build of an app without an async computed holds none of its runtime', async () => {
    const without = await buildAndReadJs(
      "import { computed, defineComponent, html, mount, signal } from 'thane';\n" +
        'const n = signal(1);\nconst double = computed(() => n() * 2);\n' +
        'export const App = defineComponent(() => html`<p>${double()}</p>`);\nmount(App);\n',
      { config: PROD_BUILD },
    );
    expect(without).not.toContain('AbortController');
    expect(without).not.toContain('throwIfAborted');

    const withOne = await buildAndReadJs(
      "import { computed, defineComponent, html, mount, signal } from 'thane';\n" +
        'const n = signal(1);\nconst double = computed(async () => (await Promise.resolve(n())) * 2);\n' +
        "export const App = defineComponent(() => html`<p>${double() ?? 0} ${String(double.error() ?? '')}</p>`);\nmount(App);\n",
      { config: PROD_BUILD },
    );
    expect(withOne).toContain('AbortController');
    expect(withOne).toContain('throwIfAborted');
  }, 60000);
});
