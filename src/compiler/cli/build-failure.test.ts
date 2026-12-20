/**
 * What a failed `thane build` prints, and what fails one. Each diagnostic is printed once, then one line that
 * counts the errors: nothing is repeated by the bundler or by the CLI, and there is no stack trace. A type error
 * fails a build unless `--no-strict-type-check` is given; a missing tsconfig.json and a source the type check
 * did not read fail it either way.
 *
 * The cases run the built CLI in a project of its own, with its output piped as a script's or an agent's is.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { TEST_TSCONFIG, createTempProject, removeTempProject, type TempProject } from '../testing/build-project.js';
import { ReportedFailure, reportedCount, toBuildMessage } from '../errors.js';

const CLI = resolve(import.meta.dir, '..', '..', '..', 'dist', 'compiler', 'cli', 'thane.js');
const DOCS = 'https://github.com/timlouw/thane/blob/master/docs/lint-rules.md';
const RULE = '---------------------------------------------------------------';

const lines = (...source: string[]): string => source.join('\n') + '\n';

const TYPE_ERRORS = lines(
  "import { defineComponent, signal, html, mount } from 'thane';",
  'export const App = defineComponent(() => {',
  "  const count = signal<number>('one');",
  "  const label: number = 'two';",
  '  return html`<p>${count()} ${label}</p>`;',
  '});',
  "mount(App, { target: document.getElementById('app')! });",
);

let project: TempProject | undefined;
afterEach(async () => {
  if (project) await removeTempProject(project);
  project = undefined;
});

/**
 * `thane build` with these arguments, in a project holding `main`: its exit status, the lines it wrote to stderr,
 * and the bundles it wrote
 */
const build = async (
  main: string,
  args: string[] = [],
  files: Record<string, string | null> = {},
): Promise<{ status: number | null; stderr: string; errors: string[]; bundles: string[] }> => {
  project = await createTempProject(main, files);
  const { status, stderr } = spawnSync(process.execPath, [CLI, 'build', ...args], {
    cwd: project.root,
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1' },
  });
  const bundles = existsSync(project.outDir) ? readdirSync(project.outDir).filter((name) => name.endsWith('.js')) : [];
  return { status, stderr, errors: stderr.trimEnd().split(/\r?\n/), bundles };
};

describe('a failed build prints each thing once', () => {
  test('a diagnostic of the compiler: its three lines, then the count', async () => {
    const { status, errors } = await build(
      lines(
        "import { defineComponent, signal, html, mount } from 'thane';",
        'export const App = defineComponent(() => {',
        '  const count = signal(1);',
        '  const double = count() * 2;',
        '  return html`<p>${double}</p>`;',
        '});',
        "mount(App, { target: document.getElementById('app')! });",
      ),
    );
    expect(status).toBe(1);
    expect(errors).toEqual([
      'src/main.ts:5:20 - error THANE417: `double` was read once from `count()` in setup and will not update.',
      '  fix: Read `count() * 2` in the template, or make `double` a `computed`.',
      `  docs: ${DOCS}#thane417`,
      'Build failed with 1 error.',
    ]);
  }, 60_000);

  test('two diagnostics are counted together, and the CLI adds no error of its own and no stack trace', async () => {
    const { status, stderr, errors } = await build(
      lines(
        "import { defineComponent, signal, computed, html, mount } from 'thane';",
        'export const App = defineComponent(() => {',
        '  const count = signal(1);',
        '  const other = signal(0);',
        '  const double = count() * 2;',
        '  const twice = computed(() => {',
        '    other(count() + 1);',
        '    return count() * 2;',
        '  });',
        '  return html`<p>${double} ${twice()}</p>`;',
        '});',
        "mount(App, { target: document.getElementById('app')! });",
      ),
    );
    expect(status).toBe(1);
    expect(errors.filter((line) => line.startsWith('src/')).map((line) => line.split(': ')[0])).toEqual([
      'src/main.ts:10:20 - error THANE417',
      'src/main.ts:7:5 - error THANE418',
    ]);
    expect(errors.at(-1)).toBe('Build failed with 2 errors.');
    expect(stderr).not.toContain('CLI Error');
    expect(stderr).not.toMatch(/^\s+at /m);
  }, 60_000);

  test("an error of the bundler's own: its block once, at the line as written, without colour codes", async () => {
    const { status, errors } = await build(
      lines(
        "import { defineComponent, signal, html, mount } from 'thane';",
        '',
        "import './missing.css';",
        'export const App = defineComponent(() => {',
        '  const count = signal(1);',
        '  return html`<p>${count()}</p>`;',
        '});',
        "mount(App, { target: document.getElementById('app')! });",
      ),
    );
    expect(status).toBe(1);
    // The bundler marks an error with X in a Windows terminal and with ✘ elsewhere
    expect(errors.map((line) => line.replace(/^✘ /, 'X '))).toEqual([
      'X [ERROR] Could not resolve "./missing.css"',
      '',
      '    src/main.ts:3:7:',
      "      3 │ import './missing.css';",
      '        ╵        ~~~~~~~~~~~~~~~',
      'Build failed with 1 error.',
    ]);
  }, 60_000);

  test('type errors: once, counted, without colour codes', async () => {
    const { status, errors } = await build(TYPE_ERRORS);
    expect(status).toBe(1);
    expect(errors).toEqual([
      '[type-check] Type check failed',
      RULE,
      "src/main.ts:3:32 - error TS2345: Argument of type 'string' is not assignable to parameter of type 'number'.",
      '',
      "3   const count = signal<number>('one');",
      '                                 ~~~~~',
      "src/main.ts:4:9 - error TS2322: Type 'string' is not assignable to type 'number'.",
      '',
      "4   const label: number = 'two';",
      '          ~~~~~',
      '',
      RULE,
      'Build failed with 2 errors.',
    ]);
  }, 60_000);
});

describe('a type error fails the build', () => {
  const TYPED = lines(
    "import { defineComponent, signal, html, mount } from 'thane';",
    'export const App = defineComponent(() => {',
    '  const count = signal(1);',
    "  const total: number = 'one';",
    '  return html`<p>${count()} ${total}</p>`;',
    '});',
    "mount(App, { target: document.getElementById('app')! });",
  );
  const TS2322 = "src/main.ts:4:9 - error TS2322: Type 'string' is not assignable to type 'number'.";

  test('it is printed, the exit status is 1 and no bundle is written', async () => {
    const { status, errors, bundles } = await build(TYPED);
    expect(status).toBe(1);
    expect(errors[0]).toBe('[type-check] Type check failed');
    expect(errors).toContain(TS2322);
    expect(errors.at(-1)).toBe('Build failed with 1 error.');
    expect(bundles).toEqual([]);
  }, 60_000);

  test('--no-strict-type-check prints it as a warning, and the build is written', async () => {
    const { status, errors, bundles } = await build(TYPED, ['--no-strict-type-check']);
    expect(status).toBe(0);
    expect(errors[0]).toBe('[type-check] Type check found issues');
    expect(errors).toContain(TS2322);
    expect(errors.join('\n')).not.toContain('Build failed');
    expect(bundles).toHaveLength(1);
  }, 60_000);

  test('`strictTypeCheck: false` in thane.config.json does the same, and --strict-type-check takes it back', async () => {
    const CONFIG = { 'thane.config.json': JSON.stringify({ strictTypeCheck: false }) };
    const lenient = await build(TYPED, [], CONFIG);
    expect(lenient.status).toBe(0);
    expect(lenient.bundles).toHaveLength(1);
    await removeTempProject(project!);
    const strict = await build(TYPED, ['--strict-type-check'], CONFIG);
    expect(strict.status).toBe(1);
    expect(strict.bundles).toEqual([]);
  }, 60_000);

  test('a clean project builds', async () => {
    const { status, stderr, bundles } = await build(TYPED.replace("'one'", '1'));
    expect({ status, stderr }).toEqual({ status: 0, stderr: '' });
    expect(bundles).toHaveLength(1);
  }, 60_000);
});

describe('a build without the types stops, with --no-strict-type-check too', () => {
  test('a project without a tsconfig.json: THANE200', async () => {
    // A package.json makes the folder a project of its own, as a user's is
    const { status, errors, bundles } = await build(
      'export const n: number = 1;\nconsole.log(n);\n',
      ['--no-strict-type-check'],
      { 'tsconfig.json': null, 'package.json': JSON.stringify({ name: 'no-tsconfig', type: 'module' }) },
    );
    expect(status).toBe(1);
    expect(errors[0]).toMatch(/^error THANE200: There is no tsconfig\.json in .+, so the type check cannot run\.$/);
    expect(errors.slice(1)).toEqual([
      '  fix: Add one that extends `thane/tsconfig.json`, as `thane init` writes it.',
      `  docs: ${DOCS}#thane200`,
      'Build failed with 1 error.',
    ]);
    expect(bundles).toEqual([]);
  }, 60_000);

  test('an entry that tsconfig.json does not include: THANE203', async () => {
    const { status, errors, bundles } = await build(
      lines(
        "import { defineComponent, signal, html, mount } from 'thane';",
        'export const App = defineComponent(() => {',
        '  const count = signal(1);',
        '  return html`<p>${count()}</p>`;',
        '});',
        "mount(App, { target: document.getElementById('app')! });",
      ),
      ['--no-strict-type-check'],
      { 'tsconfig.json': TEST_TSCONFIG.replace('./src/**/*.ts', './lib/**/*.ts'), 'lib/a.ts': 'export const a = 1;\n' },
    );
    expect(status).toBe(1);
    expect(errors).toEqual([
      'src/main.ts - error THANE203: The build compiles this file, and the type check did not read it: `tsconfig.json` does not include it.',
      "  fix: Add the file's folder to `include` in `tsconfig.json`: the compiler follows signals by their types.",
      `  docs: ${DOCS}#thane203`,
      'Build failed with 1 error.',
    ]);
    expect(bundles).toEqual([]);
  }, 60_000);

  test('a file the entry imports is read by the type check, wherever it is', async () => {
    const { status, stderr, bundles } = await build(
      lines(
        "import { defineComponent, signal, html, mount } from 'thane';",
        "import { label } from '../shared/label.js';",
        'export const App = defineComponent(() => {',
        '  const count = signal(1);',
        '  return html`<p>${label} ${count()}</p>`;',
        '});',
        "mount(App, { target: document.getElementById('app')! });",
      ),
      [],
      { 'shared/label.ts': "export const label: string = 'Count';\n" },
    );
    expect({ status, stderr }).toEqual({ status: 0, stderr: '' });
    expect(bundles).toHaveLength(1);
  }, 60_000);
});

describe('an option the command cannot read', () => {
  test('is one line that says what is wrong, without the CLI’s source or a stack', async () => {
    const { status, errors } = await build("import 'thane';", ['--port', 'abc']);
    expect(status).toBe(1);
    expect(errors).toEqual(["CLI Error: Invalid --port value 'abc': expected a number, e.g. --port 4200."]);
  });
});

describe('what a failure carries for whoever called', () => {
  test('a reported diagnostic counts one; a failure counts what it was given', () => {
    const message = toBuildMessage({
      severity: 'error',
      code: 'THANE417',
      message: 'What is wrong.',
      fix: 'What to write.',
      docs: `${DOCS}#thane417`,
    });
    expect(reportedCount(message.detail)).toBe(1);
    expect(reportedCount(new ReportedFailure('Type check failed', 3))).toBe(3);
    expect(reportedCount(new ReportedFailure('Build failed'))).toBe(1);
    // An error nothing has printed
    expect(reportedCount(undefined)).toBeNull();
    expect(reportedCount({ reported: true })).toBeNull();
    expect(new ReportedFailure('Build failed').name).toBe('ReportedFailure');
  });
});
