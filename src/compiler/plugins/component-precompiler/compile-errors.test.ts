/**
 * How a component the compiler cannot process is reported: the build fails with what is wrong, and the logger
 * prints the diagnostic once, in the one shape every diagnostic has: where, what is wrong, what to write
 * instead, and the link to the code's entry in the docs.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { runBuild } from '../../cli/build.js';
import {
  createTempProject,
  createTestBuildConfig,
  removeTempProject,
  type TempProject,
} from '../../testing/build-project.js';

const plain = (value: unknown): string => String(value).replace(/\x1b\[[0-9;]*m/g, '');

let project: TempProject | null = null;

afterEach(async () => {
  if (project) await removeTempProject(project);
  project = null;
});

/** Build `source` as src/main.ts; returns the rejection message and every console.error line. */
const buildFailing = async (source: string) => {
  project = await createTempProject(source);
  const errors: string[] = [];
  const saved = { log: console.log, info: console.info, error: console.error, warn: console.warn };
  console.log = () => {};
  console.info = () => {};
  console.warn = () => {};
  console.error = (...a: unknown[]) => errors.push(a.map(plain).join(' '));
  let outcome = 'resolved';
  try {
    await runBuild(createTestBuildConfig(project, { strictTypeCheck: false }));
  } catch (error) {
    outcome = error instanceof Error ? error.message : String(error);
  } finally {
    Object.assign(console, saved);
  }
  return { outcome, errors };
};

const COLON_ATTRIBUTE = [
  "import { defineComponent, mount } from 'thane';",
  "export const App = defineComponent('colon-attr', () => ({ template: html`<img :src=${'a.png'}>` }));",
  "mount(App, { target: document.getElementById('app')! });",
  '',
].join('\n');

describe('a component the compiler cannot process', () => {
  test('fails the build with what is wrong, and prints the diagnostic once, at the attribute', async () => {
    const r = await buildFailing(COLON_ATTRIBUTE);
    expect(r.outcome).toStartWith('Build failed: Build failed with 1 error:');
    expect(r.outcome).toContain(
      '[plugin: component-compiler] THANE006: `:src` is not a binding: the `:` prefix means nothing in a template.',
    );
    const printed = r.errors.filter((line) => line.includes('THANE006'));
    expect(printed).toHaveLength(1);
    expect(printed[0]!.replace(/^\.tmp-thane-\w+/, '<project>').split('\n')).toEqual([
      '<project>/src/main.ts:2:79 - error THANE006: `:src` is not a binding: the `:` prefix means nothing in a template.',
      '  fix: Write `src=${…}`.',
      '  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane006',
    ]);
  }, 60000);
});
