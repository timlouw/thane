/**
 * `thane check`: what a build of the same sources would report, found without building, printed once as text
 * or, with `--json`, as one object on a line each.
 *
 * The CLI cases run the built CLI in a project of its own, as a user's script does. The others call `runCheck`.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { formatCheck, runCheck, type CheckDiagnostic } from './check.js';
import {
  createTempProject,
  createTestBuildConfig,
  removeTempProject,
  type TempProject,
} from '../testing/build-project.js';

const CLI = resolve(import.meta.dir, '..', '..', '..', 'dist', 'compiler', 'cli', 'thane.js');
const DOCS = 'https://github.com/thanejs/thane/blob/master/docs/lint-rules.md';
const KEYS = ['code', 'severity', 'file', 'line', 'column', 'message', 'fix', 'docs'];

const lines = (...source: string[]): string => source.join('\n') + '\n';

/** Finding 1 (a value read once in setup), Finding 12 (a signal written in a computed), Finding 11 (a computed written) */
const FINDINGS = lines(
  "import { defineComponent, signal, computed, html, mount } from 'thane';",
  'export const App = defineComponent(() => {',
  '  const count = signal(1);',
  '  const other = signal(0);',
  '  const double = count() * 2;',
  '  const twice = computed(() => {',
  '    other(count() + 1);',
  '    return count() * 2;',
  '  });',
  '  twice(5);',
  '  return html`<p>${double} ${twice()}</p>`;',
  '});',
  "mount(App, { target: document.getElementById('app')! });",
);

/** Finding 11 and nothing else */
const COMPUTED_WRITTEN = lines(
  "import { defineComponent, signal, computed, html, mount } from 'thane';",
  'export const App = defineComponent(() => {',
  '  const count = signal(1);',
  '  const twice = computed(() => count() * 2);',
  '  twice(5);',
  '  return html`<p>${twice()}</p>`;',
  '});',
  "mount(App, { target: document.getElementById('app')! });",
);

const CLEAN = lines(
  "import { defineComponent, signal, html, mount } from 'thane';",
  'export const App = defineComponent(() => {',
  '  const count = signal(1);',
  '  return html`<p>${count()}</p>`;',
  '});',
  "mount(App, { target: document.getElementById('app')! });",
);

let project: TempProject | undefined;
afterEach(async () => {
  if (project) await removeTempProject(project);
  project = undefined;
});

const projectOf = async (main: string, files: Record<string, string> = {}): Promise<TempProject> =>
  (project = await createTempProject(main, files));

/** `thane check` with these arguments, in a project holding `main` */
const cli = async (
  main: string,
  args: string[],
  files: Record<string, string> = {},
): Promise<{ status: number | null; stdout: string; stderr: string; objects: CheckDiagnostic[] }> => {
  const { root } = await projectOf(main, files);
  const { status, stdout, stderr } = spawnSync(process.execPath, [CLI, 'check', ...args], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1' },
  });
  const objects = args.includes('--json')
    ? stdout
        .split('\n')
        .filter((line) => line !== '')
        .map((line) => JSON.parse(line) as CheckDiagnostic)
    : [];
  return { status, stdout, stderr, objects };
};

/** `runCheck` on a project holding `main`, with each file named from the project's folder */
const check = async (
  main: string,
  files: Record<string, string> = {},
  lint: Record<string, 'error' | 'warning' | 'off'> = {},
): Promise<CheckDiagnostic[]> => {
  const made = await projectOf(main, files);
  const found = await runCheck(createTestBuildConfig(made, { lint }));
  const folder = `${basename(made.root)}/`;
  return found.map((diagnostic) => ({ ...diagnostic, file: diagnostic.file?.replace(folder, '') ?? null }));
};

describe('thane check --json', () => {
  test('a file holding Findings 1, 11 and 12: one line each, and the check fails', async () => {
    const { status, stdout, stderr, objects } = await cli(FINDINGS, ['--json']);
    expect(status).toBe(1);
    expect(stderr).toBe('');
    expect(stdout.trimEnd().split('\n')).toHaveLength(3);
    for (const object of objects) expect(Object.keys(object)).toEqual(KEYS);
    expect(objects.map(({ code, severity, file, line, column }) => ({ code, severity, file, line, column }))).toEqual([
      { code: 'THANE418', severity: 'error', file: 'src/main.ts', line: 7, column: 5 },
      { code: 'THANE419', severity: 'error', file: 'src/main.ts', line: 10, column: 3 },
      { code: 'THANE417', severity: 'error', file: 'src/main.ts', line: 11, column: 20 },
    ]);
    expect(objects[2]).toEqual({
      code: 'THANE417',
      severity: 'error',
      file: 'src/main.ts',
      line: 11,
      column: 20,
      message: '`double` was read once from `count()` in setup and will not update.',
      fix: 'Read `count() * 2` in the template, or make `double` a `computed`.',
      docs: `${DOCS}#thane417`,
    });
    expect(objects.map(({ docs }) => docs)).toEqual([`${DOCS}#thane418`, `${DOCS}#thane419`, `${DOCS}#thane417`]);
  }, 60_000);

  test('a clean app: no line, and the check passes', async () => {
    const { status, stdout, stderr } = await cli(CLEAN, ['--json']);
    expect({ status, stdout, stderr }).toEqual({ status: 0, stdout: '', stderr: '' });
  }, 60_000);

  test('a warning is a line too, and alone it does not fail the check', async () => {
    const { status, objects } = await cli(COMPUTED_WRITTEN, ['--json'], {
      'thane.config.json': JSON.stringify({ lint: { THANE419: 'warning' } }),
    });
    expect(status).toBe(0);
    expect(objects.map(({ code, severity, line }) => ({ code, severity, line }))).toEqual([
      { code: 'THANE419', severity: 'warning', line: 5 },
    ]);
  }, 60_000);
});

describe('thane check', () => {
  test('a clean app passes, and nothing is built', async () => {
    const { status, stdout, stderr } = await cli(CLEAN, []);
    expect(status).toBe(0);
    expect(stderr).toBe('');
    expect(stdout.trimEnd().split('\n').at(-1)).toBe('Check passed.');
    expect(existsSync(join(project!.root, 'dist'))).toBe(false);
  }, 60_000);

  test('each diagnostic once, in the layout a build prints, then one line that counts them', async () => {
    const { status, stdout, stderr } = await cli(FINDINGS, []);
    expect(status).toBe(1);
    // What failed is said by the last line: no `CLI Error`, no stack trace
    expect(stderr).toBe('');
    const shown = stdout.trimEnd().split('\n');
    expect(shown.slice(shown.findIndex((line) => line.startsWith('src/main.ts')))).toEqual([
      'src/main.ts:7:5 - error THANE418: `other(count() + 1)` writes a signal inside the computed `twice`, which only works out its value.',
      '  fix: Make `other` a `computed`, or a `linked()` signal when a handler writes it too, or write it where the change is made.',
      `  docs: ${DOCS}#thane418`,
      'src/main.ts:10:3 - error THANE419: `twice` is a computed and cannot be written.',
      '  fix: Write the signal it reads (`count`) instead.',
      `  docs: ${DOCS}#thane419`,
      'src/main.ts:11:20 - error THANE417: `double` was read once from `count()` in setup and will not update.',
      '  fix: Read `count() * 2` in the template, or make `double` a `computed`.',
      `  docs: ${DOCS}#thane417`,
      'Check failed with 3 errors.',
    ]);
    expect(existsSync(join(project!.root, 'dist'))).toBe(false);
  }, 60_000);
});

describe('what a check finds', () => {
  test('THANE419 has the severity `lint` gives it', async () => {
    const severity = async (lint: Record<string, 'error' | 'warning' | 'off'>): Promise<string[]> => {
      const found = await check(COMPUTED_WRITTEN, {}, lint);
      if (project) await removeTempProject(project);
      return found.map((diagnostic) => `${diagnostic.code} ${diagnostic.severity}`);
    };
    expect(await severity({})).toEqual(['THANE419 error']);
    expect(await severity({ THANE419: 'warning' })).toEqual(['THANE419 warning']);
    // Off, the write is the type error it is to TypeScript
    expect(await severity({ THANE419: 'off' })).toEqual(['TS2554 error']);
  }, 60_000);

  test('a load written by hand (THANE423) has the severity `lint` gives it, as each rule has', async () => {
    const byHand = lines(
      "import { defineComponent, signal, html, mount } from 'thane';",
      'export const App = defineComponent(() => {',
      "  const name = signal('');",
      "  void fetch('/api/name').then(async (response) => name(await response.text()));",
      '  return html`<p>${name()}</p>`;',
      '});',
      "mount(App, { target: document.getElementById('app')! });",
    );
    const severity = async (lint: Record<string, 'error' | 'warning' | 'off'>): Promise<string[]> => {
      const found = await check(byHand, {}, lint);
      if (project) await removeTempProject(project);
      return found.map((diagnostic) => `${diagnostic.code} ${diagnostic.severity} ${diagnostic.line}`);
    };
    expect(await severity({})).toEqual(['THANE423 error 4']);
    // A project that is moving its loads to async computeds sees each, and builds
    expect(await severity({ THANE423: 'warning' })).toEqual(['THANE423 warning 4']);
    expect(await severity({ THANE423: 'off' })).toEqual([]);
  }, 60_000);

  test('a load written by hand (THANE423) is found where a function of another file writes the signal', async () => {
    const found = await check(
      lines(
        "import { defineComponent, html, mount } from 'thane';",
        "import { fill, session, settle, wait } from './session.js';",
        'export const App = defineComponent(() => ({',
        '  template: html`<p>${session.name()}</p>`,',
        '  onMount: async () => {',
        '    session.set("before");',
        '    void wait().then(fill);',
        '    settle(wait(), (name) => session.set(name));',
        '    session.set(await wait());',
        '    session.later();',
        '  },',
        '}));',
        "mount(App, { target: document.getElementById('app')! });",
      ),
      {
        'src/session.ts': lines(
          "import { signal } from 'thane';",
          "const name = signal('');",
          'export const fill = (value: string): void => void name(value);',
          'export const session = {',
          '  name,',
          '  set(value: string): void {',
          '    name(value);',
          '  },',
          "  later: () => setTimeout(() => name('late')),",
          '};',
          "export const wait = async (): Promise<string> => 'a name';",
          'export const settle = (from: Promise<string>, keep: (value: string) => void): void => void from.then(keep);',
        ),
      },
    );
    // Not the write before the first `await`, and not what `later` schedules
    expect(
      found.map(({ code, line, message }) => `${code} ${line} ${message.split(' ').slice(0, 7).join(' ')}`),
    ).toEqual([
      'THANE423 7 `fill()` writes `name` in `.then()` outside an',
      'THANE423 8 `session.set()` writes `name` in a callback of',
      'THANE423 9 `session.set()` writes `name` after an `await` outside',
    ]);
  }, 60_000);

  test('a type error: its TypeScript code and message, no fix and no docs', async () => {
    const found = await check(CLEAN.replace('signal(1)', "signal<number>('one')"));
    expect(found).toEqual([
      {
        code: 'TS2345',
        severity: 'error',
        file: 'src/main.ts',
        line: 3,
        column: 32,
        message: "Argument of type 'string' is not assignable to parameter of type 'number'.",
        fix: null,
        docs: null,
      },
    ]);
  }, 60_000);

  test('an error in a file does not hide the errors of the files it imports', async () => {
    const found = await check(
      lines(
        "import { defineComponent, signal, html, mount } from 'thane';",
        "import { List } from './list.js';",
        'export const App = defineComponent(() => {',
        '  const count = signal(1);',
        '  const double = count() * 2;',
        '  return html`<p>${double}</p>${List({})}`;',
        '});',
        "mount(App, { target: document.getElementById('app')! });",
      ),
      {
        'src/list.ts': lines(
          "import { defineComponent, signal, html, repeat } from 'thane';",
          'export const List = defineComponent(() => {',
          "  const items = signal([{ id: 1, name: 'a' }]);",
          '  return html`<ul>${repeat(items(), ({ id, name }) => html`<li data-id=${id}>${name}</li>`)}</ul>`;',
          '});',
        ),
      },
    );
    // By file, then by where in the file
    expect(found.map(({ code, file, line }) => ({ code, file, line }))).toEqual([
      { code: 'THANE010', file: 'src/list.ts', line: 4 },
      { code: 'THANE417', file: 'src/main.ts', line: 6 },
    ]);
  }, 60_000);

  test('an import the bundler cannot resolve is a BUILD error, at its line in the file as written', async () => {
    const found = await check(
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
    expect(found).toEqual([
      {
        code: 'BUILD',
        severity: 'error',
        file: 'src/main.ts',
        line: 3,
        column: 8,
        message: 'Could not resolve: "./missing.css"',
        fix: null,
        docs: null,
      },
    ]);
  }, 60_000);

  test("a module that is not there is one error, the type check's: the bundler's is the same line", async () => {
    const found = await check(
      lines(
        "import { defineComponent, html, mount } from 'thane';",
        "import { gone } from './gone.js';",
        'export const App = defineComponent(() => html`<p>${gone}</p>`);',
        "mount(App, { target: document.getElementById('app')! });",
      ),
    );
    expect(found.map(({ code, line, column }) => ({ code, line, column }))).toEqual([
      { code: 'TS2307', line: 2, column: 22 },
    ]);
  }, 60_000);

  test('a project without a tsconfig.json fails the check with THANE200', async () => {
    project = await createTempProject(CLEAN, { 'tsconfig.json': null });
    const found = await runCheck(createTestBuildConfig(project));
    expect(found.map(({ code, severity, file, line }) => ({ code, severity, file, line }))).toEqual([
      { code: 'THANE200', severity: 'error', file: null, line: null },
    ]);
  }, 60_000);
});

describe('formatCheck', () => {
  const diagnostic = (over: Partial<CheckDiagnostic>): CheckDiagnostic => ({
    code: 'THANE417',
    severity: 'error',
    file: 'src/main.ts',
    line: 4,
    column: 9,
    message: 'What is wrong.',
    fix: 'What to write.',
    docs: `${DOCS}#thane417`,
    ...over,
  });

  test('a diagnostic with its place, its fix and its docs', () => {
    expect(formatCheck([diagnostic({})])).toBe(
      [
        'src/main.ts:4:9 - error THANE417: What is wrong.',
        '  fix: What to write.',
        `  docs: ${DOCS}#thane417`,
        'Check failed with 1 error.',
      ].join('\n'),
    );
  });

  test('one about a whole file, one about no file, one with no fix and no docs', () => {
    expect(
      formatCheck([
        diagnostic({ line: null, column: null, fix: null, docs: null }),
        diagnostic({ code: 'THANE200', file: null, line: null, column: null, docs: null }),
        diagnostic({ code: 'TS2322', fix: null, docs: null }),
      ]),
    ).toBe(
      [
        'src/main.ts - error THANE417: What is wrong.',
        'error THANE200: What is wrong.',
        '  fix: What to write.',
        'src/main.ts:4:9 - error TS2322: What is wrong.',
        'Check failed with 3 errors.',
      ].join('\n'),
    );
  });

  test('the last line counts errors and warnings, and says whether the check passed', () => {
    const ending = (...severities: CheckDiagnostic['severity'][]): string | undefined =>
      formatCheck(severities.map((severity) => diagnostic({ severity })))
        .split('\n')
        .at(-1);
    expect(ending()).toBe('Check passed.');
    // One last line for every check without an error; the count of its warnings is the line before
    expect(ending('warning')).toBe('Check passed.');
    expect(ending('warning', 'warning')).toBe('Check passed.');
    expect(
      formatCheck([diagnostic({ severity: 'warning' })])
        .split('\n')
        .slice(-2),
    ).toEqual(['1 warning.', 'Check passed.']);
    expect(
      formatCheck([diagnostic({ severity: 'warning' }), diagnostic({ severity: 'warning' })])
        .split('\n')
        .at(-2),
    ).toBe('2 warnings.');
    expect(ending('error')).toBe('Check failed with 1 error.');
    expect(ending('error', 'warning')).toBe('Check failed with 1 error and 1 warning.');
    expect(ending('error', 'error', 'warning', 'warning')).toBe('Check failed with 2 errors and 2 warnings.');
    expect(formatCheck([diagnostic({ severity: 'warning' })]).split('\n')[0]).toBe(
      'src/main.ts:4:9 - warning THANE417: What is wrong.',
    );
  });
});
