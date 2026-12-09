/**
 * What a failed `thane build` prints: each diagnostic once, then one line that counts the errors. Nothing is
 * repeated by the bundler or by the CLI, and there is no stack trace.
 *
 * The cases run the built CLI in a project of its own, with its output piped as a script's or an agent's is.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { TEST_TSCONFIG, createTempProject, removeTempProject, type TempProject } from '../testing/build-project.js';
import { ReportedFailure, reportedCount, toBuildMessage } from '../errors.js';

const CLI = resolve(import.meta.dir, '..', '..', '..', 'dist', 'compiler', 'cli', 'thane.js');
const DOCS = 'https://github.com/timlouw/thane/blob/master/docs/lint-rules.md';
const RULE = '---------------------------------------------------------------';

const lines = (...source: string[]): string => source.join('\n') + '\n';

let project: TempProject | undefined;
afterEach(async () => {
  if (project) await removeTempProject(project);
  project = undefined;
});

/** `thane build` with these arguments, in a project holding `main`: its exit status and the lines it wrote to stderr */
const build = async (
  main: string,
  args: string[] = [],
): Promise<{ status: number | null; stderr: string; errors: string[] }> => {
  project = await createTempProject(main, { 'tsconfig.json': TEST_TSCONFIG });
  const { status, stderr } = spawnSync(process.execPath, [CLI, 'build', ...args], {
    cwd: project.root,
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1' },
  });
  return { status, stderr, errors: stderr.trimEnd().split(/\r?\n/) };
};

describe('a failed build prints each thing once', () => {
  test('a diagnostic of the compiler: its three lines, then the count', async () => {
    const { status, errors } = await build(
      lines(
        "import { defineComponent, signal, html, mount } from 'thane';",
        "export const App = defineComponent('stale-app', () => {",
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
        "export const App = defineComponent('two-app', () => {",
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
        "export const App = defineComponent('styled-app', () => {",
        '  const count = signal(1);',
        '  return html`<p>${count()}</p>`;',
        '});',
        "mount(App, { target: document.getElementById('app')! });",
      ),
    );
    expect(status).toBe(1);
    expect(errors).toEqual([
      'X [ERROR] Could not resolve "./missing.css"',
      '',
      '    src/main.ts:3:7:',
      "      3 │ import './missing.css';",
      '        ╵        ~~~~~~~~~~~~~~~',
      'Build failed with 1 error.',
    ]);
  }, 60_000);

  test('a strict type check: the type errors once, counted, without colour codes', async () => {
    const { status, errors } = await build(
      lines(
        "import { defineComponent, signal, html, mount } from 'thane';",
        "export const App = defineComponent('typed-app', () => {",
        "  const count = signal<number>('one');",
        "  const label: number = 'two';",
        '  return html`<p>${count()} ${label}</p>`;',
        '});',
        "mount(App, { target: document.getElementById('app')! });",
      ),
      ['--strict-type-check'],
    );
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
