/**
 * A drive's letter is taken either way on Windows. Whichever way the folder is written that a command runs in, and
 * its options, the command says and writes the same.
 *
 * The cases run the built CLI in a project of its own, as a user's script does.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createTempProject, removeTempProject, type TempProject } from '../testing/build-project.js';
import { withCapitalDrive } from './drive-letter.js';

const CLI = resolve(import.meta.dir, '..', '..', '..', 'dist', 'compiler', 'cli', 'thane.js');
const lines = (...source: string[]): string => source.join('\n') + '\n';

/** A load written by hand, which a function of the other file writes, and a name that is not there */
const MISTAKES = lines(
  "import { defineComponent, html, mount } from 'thane';",
  "import { fill, name, wait } from './session.js';",
  'export const App = defineComponent(() => ({',
  '  template: html`<p>${name()}</p>`,',
  '  onMount: () => void wait().then(fill),',
  '}));',
  "mount(App, { target: document.getElementById('app')! });",
  'missing();',
);
const SESSION = lines(
  "import { signal } from 'thane';",
  "export const name = signal('');",
  'export const fill = (value: string): void => void name(value);',
  "export const wait = async (): Promise<string> => 'a name';",
);
const CLEAN = lines(
  "import { defineComponent, html, mount } from 'thane';",
  'const App = defineComponent(() => html`<p>Hello</p>`);',
  "mount(App, { target: document.getElementById('app')! });",
);

let project: TempProject | undefined;
afterEach(async () => {
  if (project) await removeTempProject(project);
  project = undefined;
});

const small = (path: string): string => path[0]!.toLowerCase() + path.slice(1);
const thane = (cwd: string, ...args: string[]) =>
  spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });

/** The script that the built page asks for */
const scriptOf = ({ outDir }: TempProject): string =>
  /<script type="module" src="\/([^"]+)"/.exec(readFileSync(join(outDir, 'index.html'), 'utf8'))![1]!;

describe.skipIf(process.platform !== 'win32')('a folder whose drive has a small letter', () => {
  test('a check finds in it what it finds under the capital one', async () => {
    project = await createTempProject(MISTAKES, { 'src/session.ts': SESSION });
    const [capital, other] = [project.root, small(project.root)].map((cwd) => thane(cwd, 'check', '--json').stdout);
    const codes = capital!
      .trimEnd()
      .split('\n')
      .map((line) => (JSON.parse(line) as { code: string }).code);
    expect(codes).toContain('THANE423');
    expect(codes).toContain('TS2304');
    expect(other).toBe(capital!);
  }, 60_000);

  test('the page that a build writes in it asks for the script that is there', async () => {
    project = await createTempProject(CLEAN);
    expect(thane(small(project.root), 'build', '--prod').status).toBe(0);
    expect(existsSync(join(project.outDir, scriptOf(project)))).toBe(true);
  }, 60_000);

  test('so does one that is given its paths so', async () => {
    project = await createTempProject(CLEAN);
    const { entryPath, outDir, htmlPath, root } = project;
    const paths = ['--entry', small(entryPath), '--out', small(outDir), '--html', small(htmlPath)];
    expect(thane(root, 'build', '--prod', ...paths).status).toBe(0);
    expect(existsSync(join(outDir, scriptOf(project)))).toBe(true);
  }, 60_000);

  test('only the letter of a drive is changed', () => {
    expect(withCapitalDrive('c:\\app\\src')).toBe('C:\\app\\src');
    expect(withCapitalDrive('C:\\app')).toBe('C:\\app');
    expect(withCapitalDrive('src/main.ts')).toBe('src/main.ts');
    expect(withCapitalDrive('\\\\server\\c\\app')).toBe('\\\\server\\c\\app');
  });
});
