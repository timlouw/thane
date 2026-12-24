/**
 * Characterisation of the type check: what the plugin's onStart resolves or rejects with, and what it logs,
 * for clean and failing projects, strict and not, with and without a tsconfig.json; what it hands over in
 * place of that when it is given `collect`, as `thane check` gives it; and what it says of a source the build
 * loads that the check did not read.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { displayPath, docsFor } from '../../errors.js';
import { createTypeSource, type TypeSource } from '../../utils/callee-kinds.js';
import { typeCheckHooks } from '../../testing/build-project.js';
import type { TypeCheckResult } from './tsc-type-checker.js';

const TSCONFIG = JSON.stringify({
  compilerOptions: { target: 'ESNext', module: 'ESNext', moduleResolution: 'Bundler', strict: true, noEmit: true },
  include: ['./src/**/*.ts', './.thane/types/**/*.d.ts'],
});

let root = '';
const project = (name: string, source: string | null, withConfig = true): string => {
  const dir = join(root, name);
  mkdirSync(join(dir, 'src'), { recursive: true });
  if (withConfig) writeFileSync(join(dir, 'tsconfig.json'), TSCONFIG);
  if (source !== null) writeFileSync(join(dir, 'src', 'main.ts'), source);
  return dir;
};

let clean = '';
let failing = '';
let noConfig = '';
let unreadable = '';

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'thane-typecheck-'));
  clean = project('clean', 'export const n: number = 1;\n');
  failing = project('failing', "export const n: number = 'one';\n");
  noConfig = project('no-config', 'export const n = 1;\n', false);
  unreadable = project('unreadable', 'export const n = 1;\n', false);
  writeFileSync(join(unreadable, 'tsconfig.json'), '{ "compilerOptions": ');
  // A file beside `src`, which the tsconfig.json does not include and nothing in `src` imports
  mkdirSync(join(clean, 'extra'));
  writeFileSync(join(clean, 'extra', 'other.ts'), 'export const other = 2;\n');
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

const plain = (value: unknown): string => String(value).replace(/\x1b\[[0-9;]*m/g, '');

/** Run `fn` with console output captured; returns how it settled and every line by stream. */
const capture = async (fn: () => Promise<void>) => {
  const lines = { log: [] as string[], warn: [] as string[], error: [] as string[] };
  const saved = { log: console.log, warn: console.warn, error: console.error };
  console.log = (...a: unknown[]) => lines.log.push(a.map(plain).join(' '));
  console.warn = (...a: unknown[]) => lines.warn.push(a.map(plain).join(' '));
  console.error = (...a: unknown[]) => lines.error.push(a.map(plain).join(' '));
  let outcome = 'resolved';
  try {
    await fn();
  } catch (error) {
    outcome = `rejected: ${error instanceof Error ? error.message : String(error)}`;
  } finally {
    Object.assign(console, saved);
  }
  return { outcome, ...lines };
};

/** The plugin's onStart callback, as the bundler would call it. */
const onStartOf = (options: {
  strict?: boolean;
  projectRoot?: string;
  types?: TypeSource;
  collect?: (result: TypeCheckResult) => void;
}): (() => Promise<void>) => {
  const { start } = typeCheckHooks(options);
  return async () => {
    const result = await start();
    // What the bundler is handed fails the build as a rejection does
    const errors = result?.errors ?? [];
    if (errors.length > 0) throw new Error(`the bundler is given: ${errors.map((error) => error.text).join('; ')}`);
  };
};

const RUNNING = '[type-check] Running TypeScript type check...';
const RULE = '---------------------------------------------------------------';

describe('TSCTypeCheckerPlugin', () => {
  test('a clean project resolves and logs only the start line', async () => {
    const r = await capture(onStartOf({ strict: true, projectRoot: clean }));
    expect(r).toEqual({ outcome: 'resolved', log: [RUNNING], warn: [], error: [] });
  }, 30000);

  test('strict: a type error rejects, after printing the diagnostics', async () => {
    const r = await capture(onStartOf({ strict: true, projectRoot: failing }));
    expect(r.outcome).toBe('rejected: TypeScript type check failed with 1 error(s)');
    expect(r.log).toEqual([RUNNING]);
    expect(r.warn).toEqual([]);
    expect(r.error.length).toBe(4);
    expect(r.error[0]).toBe('[type-check] Type check failed');
    expect([r.error[1], r.error[3]]).toEqual([RULE, RULE]);
    expect(r.error[2]).toContain('TS2322');
  }, 30000);

  test('not strict: a type error is a warning and resolves', async () => {
    const r = await capture(onStartOf({ strict: false, projectRoot: failing }));
    expect(r.outcome).toBe('resolved');
    expect(r.log).toEqual([RUNNING]);
    expect(r.warn).toEqual(['[type-check] Type check found issues']);
    expect(r.error.length).toBe(3);
    expect(r.error[1]).toContain('TS2322');
  }, 30000);

  test('no tsconfig.json: the build stops with THANE200, strict or not', async () => {
    const problem = `There is no tsconfig.json in ${displayPath(noConfig)}, so the type check cannot run.`;
    for (const strict of [true, false]) {
      const r = await capture(onStartOf({ strict, projectRoot: noConfig }));
      expect(r.outcome).toBe(`rejected: the bundler is given: THANE200: ${problem}`);
      expect(r.log).toEqual([]);
      expect(r.warn).toEqual([]);
      expect(r.error).toEqual([
        [
          `error THANE200: ${problem}`,
          '  fix: Add one that extends `thane/tsconfig.json`, as `thane init` writes it.',
          `  docs: ${docsFor('THANE200')}`,
        ].join('\n'),
      ]);
    }
  }, 30000);

  test('what is wrong in a tsconfig.json is a type error, where it is written', async () => {
    const dir = project('options', 'export {};\n');
    const errorsWith = async (config: string): Promise<string> => {
      writeFileSync(join(dir, 'tsconfig.json'), config);
      return (await capture(onStartOf({ projectRoot: dir }))).error.join('\n');
    };
    expect(await errorsWith(`{ "compilerOptions": { "strictt": true }, "include": ["src"] }`)).toMatch(
      /tsconfig\.json:1:24 - error TS5025: Unknown compiler option 'strictt'\. Did you mean 'strict'\?/,
    );
    expect(await errorsWith(`{ "extends": "./none.json", "include": ["src"] }`)).toMatch(
      /Cannot read file '.*none\.json'/,
    );
    expect(await errorsWith(`{ "compilerOptions": { "baseUrl": "." }, "include": ["src"] }`)).toContain(
      "Option 'baseUrl' has been removed",
    );
  }, 30000);

  test('a tsconfig.json that cannot be read stops the build too, strict or not', async () => {
    for (const strict of [true, false]) {
      const r = await capture(onStartOf({ strict, projectRoot: unreadable }));
      expect(r.outcome).toStartWith('rejected: the bundler is given: THANE200: tsconfig.json could not be read: ');
      expect(r.error).toHaveLength(1);
      expect(r.error[0]).toContain('  fix: Correct the file: it is JSON, and comments are allowed.');
    }
  }, 30000);

  test('given `collect`: what it found is handed over, and it prints none of it and fails nothing', async () => {
    const collected: TypeCheckResult[] = [];
    const collect = (result: TypeCheckResult): void => void collected.push(result);
    const r = await capture(onStartOf({ strict: true, projectRoot: failing, collect }));
    expect(r).toEqual({ outcome: 'resolved', log: [RUNNING], warn: [], error: [] });
    expect(
      collected.map(({ own, config, typeErrors }) => [own, config, typeErrors.map((error) => error.code)]),
    ).toEqual([[[], undefined, [2322]]]);

    // A project without a tsconfig.json: the diagnostic a strict build prints, and that the file is missing
    const none = await capture(onStartOf({ projectRoot: noConfig, collect }));
    expect(none).toEqual({ outcome: 'resolved', log: [], warn: [], error: [] });
    expect(collected[1]!.config).toMatchObject({ code: 'THANE200', severity: 'error' });
    expect(collected[1]!.typeErrors).toEqual([]);
  }, 30000);

  test('a check that cannot run rejects, in a build and with `collect`: it has not passed', async () => {
    // A source of types that refuses the program it is handed
    const refusing = (): TypeSource => {
      const types = createTypeSource();
      return {
        ...types,
        use: (checked) => {
          if (checked) throw new Error('no program today');
        },
      };
    };
    for (const strict of [true, false]) {
      const built = await capture(onStartOf({ strict, projectRoot: clean, types: refusing() }));
      expect(built.outcome).toBe('rejected: no program today');
    }

    const collected: TypeCheckResult[] = [];
    const checked = await capture(
      onStartOf({ projectRoot: clean, types: refusing(), collect: (result) => void collected.push(result) }),
    );
    expect(checked.outcome).toBe('rejected: no program today');
    expect(checked.error).toEqual([]);
    expect(collected).toEqual([]);
  }, 30000);

  describe('a source the build loads', () => {
    const src = (): string => join(clean, 'src', 'main.ts');
    const other = (): string => join(clean, 'extra', 'other.ts');
    const UNCHECKED =
      'error THANE203: The build compiles this file, and the type check did not read it: `tsconfig.json` does not include it.';

    test('that the check read passes; one it did not read is THANE203 and stops the build', async () => {
      const hooks = typeCheckHooks({ strict: false, projectRoot: clean, types: createTypeSource() });
      const r = await capture(async () => void (await hooks.start()));
      expect(r.outcome).toBe('resolved');

      let loaded: ReturnType<typeof hooks.load>;
      const read = await capture(async () => void (loaded = hooks.load(src())));
      expect(loaded).toBeUndefined();
      expect(read.error).toEqual([]);

      const unread = await capture(async () => void (loaded = hooks.load(other())));
      expect(unread.error).toEqual([
        [
          `${displayPath(other())} - ${UNCHECKED}`,
          "  fix: Add the file's folder to `include` in `tsconfig.json`: the compiler follows signals by their types.",
          `  docs: ${docsFor('THANE203')}`,
        ].join('\n'),
      ]);
      expect(loaded!.errors!.map((error) => error.text)).toEqual([
        'THANE203: The build compiles this file, and the type check did not read it: `tsconfig.json` does not include it.',
      ]);
    }, 30000);

    test("a file of a package, or from outside the project's folder, is not the project's to include", async () => {
      const hooks = typeCheckHooks({ strict: false, projectRoot: clean, types: createTypeSource() });
      await capture(async () => void (await hooks.start()));
      expect(hooks.load(join(clean, 'node_modules', 'some-package', 'index.ts'))).toBeUndefined();
      // The framework's own sources, where an app in its repository reads them through `paths`
      expect(hooks.load(join(root, 'framework', 'runtime', 'internal.ts'))).toBeUndefined();
    }, 30000);

    test('without a program nothing is said of a file: THANE200 has stopped the build', async () => {
      const hooks = typeCheckHooks({ strict: false, projectRoot: noConfig, types: createTypeSource() });
      // Before the build's check has run, and after one that made no program
      expect(hooks.load(join(noConfig, 'src', 'main.ts'))).toBeUndefined();
      await capture(async () => void (await hooks.start()));
      const r = await capture(async () => void hooks.load(join(noConfig, 'src', 'main.ts')));
      expect(r.error).toEqual([]);
      expect(hooks.load(join(noConfig, 'src', 'main.ts'))).toBeUndefined();
    }, 30000);

    test('given `collect`, it is reported and the load goes on, so a check reads the files it imports', async () => {
      const hooks = typeCheckHooks({ projectRoot: clean, types: createTypeSource(), collect: () => {} });
      await capture(async () => void (await hooks.start()));
      let loaded: ReturnType<typeof hooks.load> = {};
      const r = await capture(async () => void (loaded = hooks.load(other())));
      expect(loaded).toBeUndefined();
      expect(r.error).toHaveLength(1);
      expect(r.error[0]).toContain(UNCHECKED);
    }, 30000);
  });

  test('strict is the default', async () => {
    const r = await capture(onStartOf({ projectRoot: failing }));
    expect(r.outcome).toBe('rejected: TypeScript type check failed with 1 error(s)');
  }, 30000);

  test('every build runs the check again, after a failure too', async () => {
    const onStart = onStartOf({ strict: true, projectRoot: failing });
    const first = await capture(onStart);
    const second = await capture(onStart);
    expect([first.outcome, second.outcome]).toEqual([
      'rejected: TypeScript type check failed with 1 error(s)',
      'rejected: TypeScript type check failed with 1 error(s)',
    ]);
    expect(second.log).toEqual([RUNNING]);

    const cleanStart = onStartOf({ strict: true, projectRoot: clean });
    await capture(cleanStart);
    expect((await capture(cleanStart)).log).toEqual([RUNNING]);
  }, 60000);
});
