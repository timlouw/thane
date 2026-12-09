/**
 * Reactivity findings the build should refuse. Each test asserts the correct behaviour; one that is still
 * open is `test.failing`, which passes while the assertion fails and fails once it holds, so the fix has
 * to remove the marker. The findings a page shows are in e2e/tests/findings.spec.ts.
 *
 * The builds run without the strict type check, as `thane build` does by default.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { runBuild } from './cli/build.js';
import {
  TEST_TSCONFIG,
  createTempProject,
  createTestBuildConfig,
  removeTempProject,
  type TempProject,
} from './testing/build-project.js';

const plain = (value: unknown): string => String(value).replace(/\x1b\[[0-9;]*m/g, '');

let project: TempProject | null = null;

afterEach(async () => {
  if (project) await removeTempProject(project);
  project = null;
});

/**
 * Builds `source` as src/main.ts, beside `files`. Returns 'resolved' or the rejection message, followed by
 * everything the build printed.
 */
const build = async (source: string, files: Record<string, string> = {}): Promise<string> => {
  project = await createTempProject(source, files);
  const printed: string[] = [];
  const saved = { log: console.log, info: console.info, error: console.error, warn: console.warn };
  const capture = (...a: unknown[]) => void printed.push(a.map(plain).join(' '));
  console.log = capture;
  console.info = capture;
  console.warn = capture;
  console.error = capture;
  let outcome = 'resolved';
  try {
    await runBuild(createTestBuildConfig(project, { strictTypeCheck: false }));
  } catch (error) {
    outcome = error instanceof Error ? error.message : String(error);
  } finally {
    Object.assign(console, saved);
  }
  return [outcome, ...printed].join('\n');
};

const component = (setup: string[]): string =>
  [
    "import { defineComponent, signal, computed, html, mount } from 'thane';",
    "export const App = defineComponent('finding-app', () => {",
    ...setup.map((line) => `  ${line}`),
    '});',
    "mount(App, { target: document.getElementById('app')! });",
    '',
  ].join('\n');

describe('Finding 1: a signal read into a setup variable, shown in a template', () => {
  const MOUNT = "mount(App, { target: document.getElementById('app')! });";

  test('fails the build with THANE417: a signal the file declares', async () => {
    const output = await build(
      component(['const count = signal(0);', 'const double = count() * 2;', 'return html`<p>${double}</p>`;']),
    );
    expect(output).not.toStartWith('resolved');
    expect(output).toContain('THANE417');
    expect(output).toContain('`double` was read once from `count()` in setup and will not update.');
    expect(output).toContain('Read `count() * 2` in the template, or make `double` a `computed`.');
  }, 60000);

  test('fails the build with THANE417: a signal of a store, which the type check knows', async () => {
    const output = await build(
      [
        "import { defineComponent, html, mount } from 'thane';",
        "import { user } from './store.js';",
        "export const App = defineComponent('finding-app', () => {",
        '  const name = user().name;',
        '  return html`<p>${name}</p>`;',
        '});',
        MOUNT,
        '',
      ].join('\n'),
      {
        'tsconfig.json': TEST_TSCONFIG,
        'src/store.ts': "import { signal } from 'thane';\nexport const user = signal({ name: 'Ada' });\n",
      },
    );
    expect(output).not.toStartWith('resolved');
    expect(output).toContain('THANE417');
    expect(output).toContain('`name` was read once from `user()` in setup and will not update.');
  }, 60000);

  test('fails the build with THANE417: a signal prop that is called, and a prop that is a value', async () => {
    const output = await build(
      [
        "import { defineComponent, signal, html, mount, type Signal } from 'thane';",
        "const Sized = defineComponent<{ size: Signal<number>; label: string }>('finding-sized', ({ props }) => {",
        '  const size = props.size();',
        '  const { label } = props;',
        '  return html`<p title=${label}>${size}</p>`;',
        '});',
        "export const App = defineComponent('finding-app', () => {",
        '  const size = signal(1);',
        "  return html`<div>${Sized({ size, label: 'Size' })}</div>`;",
        '});',
        MOUNT,
        '',
      ].join('\n'),
      { 'tsconfig.json': TEST_TSCONFIG },
    );
    expect(output).not.toStartWith('resolved');
    expect(output).toContain('`size` was read once from `props.size()` in setup and will not update.');
    expect(output).toContain('`label` was read once from `props` in setup and will not update.');
    expect(output).toContain('Read `props.label` in the template, or make `label` a `computed`.');
  }, 60000);

  test('builds a variable that reads no signal, and one that is read once on purpose', async () => {
    const output = await build(
      [
        "import { defineComponent, signal, html, mount, untrack } from 'thane';",
        "export const App = defineComponent('finding-app', () => {",
        '  const count = signal(0);',
        "  const label = 'Total';",
        '  const first = untrack(() => count());',
        '  return html`<p title=${label}>${first} ${count()}</p>`;',
        '});',
        MOUNT,
        '',
      ].join('\n'),
      { 'tsconfig.json': TEST_TSCONFIG },
    );
    expect(output).toStartWith('resolved');
    expect(output).not.toContain('THANE417');
  }, 60000);
});

describe('Finding 11: a write to a computed', () => {
  test('fails the build with THANE419, in place of the type error, once', async () => {
    const output = await build(
      component([
        'const n = signal(1);',
        'const dbl = computed(() => n() * 2);',
        'dbl(5);',
        'return html`<p>${dbl()}</p>`;',
      ]),
      { 'tsconfig.json': TEST_TSCONFIG },
    );
    expect(output).not.toStartWith('resolved');
    expect(output).toContain('src/main.ts:5:3 - error THANE419: `dbl` is a computed and cannot be written.');
    expect(output).toContain('fix: Write the signal it reads (`n`) instead.');
    expect(output.split(' - error THANE419').length - 1).toBe(1);
    expect(output).not.toContain('TS2554');
  }, 60000);
});

describe('Finding 12: a write inside a computed', () => {
  test('fails the build with THANE418', async () => {
    const output = await build(
      component([
        'const n = signal(1);',
        'const other = signal(0);',
        'const dbl = computed(() => {',
        '  other(n() + 1);',
        '  return n() * 2;',
        '});',
        'return html`<p>${dbl()}</p><p>${other()}</p>`;',
      ]),
    );
    expect(output).not.toStartWith('resolved');
    expect(output).toContain('THANE418');
    expect(output).toContain(
      '`other(n() + 1)` writes a signal inside the computed `dbl`, which only works out its value.',
    );
    expect(output).toContain('Make `other` a `computed` of its own, or write it in an `effect()`.');
  }, 60000);

  test('fails the build with THANE418: a computed of a store module, which holds no component', async () => {
    const output = await build(
      [
        "import { defineComponent, html, mount } from 'thane';",
        "import { total } from './store.js';",
        "export const App = defineComponent('finding-app', () => html`<p>${total()}</p>`);",
        "mount(App, { target: document.getElementById('app')! });",
        '',
      ].join('\n'),
      {
        'tsconfig.json': TEST_TSCONFIG,
        'src/store.ts': [
          "import { signal, computed } from 'thane';",
          'export const count = signal(1);',
          'export const last = signal(0);',
          'export const total = computed(() => {',
          '  last(count());',
          '  return count() * 2;',
          '});',
          '',
        ].join('\n'),
      },
    );
    expect(output).not.toStartWith('resolved');
    expect(output).toContain('THANE418');
    expect(output).toContain('store.ts:5:3');
    expect(output).toContain(
      '`last(count())` writes a signal inside the computed `total`, which only works out its value.',
    );
  }, 60000);

  test('a write that a function the computed calls makes builds: a development build reports it as it runs', async () => {
    const output = await build(
      component([
        'const n = signal(1);',
        'const other = signal(0);',
        'const record = (value: number) => other(value);',
        'const dbl = computed(() => record(n()) * 2);',
        'return html`<p>${dbl()}</p><p>${other()}</p>`;',
      ]),
    );
    expect(output).toStartWith('resolved');
  }, 60000);
});
