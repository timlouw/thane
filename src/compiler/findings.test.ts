/**
 * Reactivity findings the build should refuse. Each test asserts the correct behaviour; one that is still
 * open is `test.failing`, which passes while the assertion fails and fails once it holds, so the fix has
 * to remove the marker. The findings a page shows are in e2e/tests/findings.spec.ts.
 *
 * Both builds run without the strict type check, as `thane build` does by default.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { runBuild } from './cli/build.js';
import {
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

/** Builds `source` as src/main.ts. Returns 'resolved' or the rejection message, followed by everything the build printed. */
const build = async (source: string): Promise<string> => {
  project = await createTempProject(source);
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

describe('Finding 11: a write to a computed', () => {
  // Open until the build has a rule for it: today the type checker prints TS2554 and the build succeeds
  test.failing(
    'fails the build with THANE419',
    async () => {
      const output = await build(
        component([
          'const n = signal(1);',
          'const dbl = computed(() => n() * 2);',
          'dbl(5);',
          'return html`<p>${dbl()}</p>`;',
        ]),
      );
      expect(output).not.toStartWith('resolved');
      expect(output).toContain('THANE419');
    },
    60000,
  );
});

describe('Finding 12: a write inside a computed', () => {
  // Open until the build has a rule for it: today the write is accepted
  test.failing(
    'fails the build with THANE418',
    async () => {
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
    },
    60000,
  );
});
