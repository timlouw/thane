/**
 * `thane init` and `thane generate component`: the files they write, that they never write over a file, and that
 * a project `thane init` creates (whose tsconfig.json extends `thane/tsconfig.json`) passes `thane check` and
 * builds. The project has a store, and the guide for agents under a line that names its version.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { componentFiles, generateComponent, initProject, projectGuide } from './scaffold.js';
import { resolveCLIOptions } from './cli-common.js';

const REPO = resolve(import.meta.dir, '..', '..', '..');
const root = mkdtempSync(join(tmpdir(), 'thane-scaffold-'));
let count = 0;
const fresh = (): string => {
  const dir = join(root, `p${count++}`);
  mkdirSync(dir);
  return dir;
};

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('thane generate component', () => {
  test('a component in a folder of its name: name.component.ts and .css, exported in PascalCase', () => {
    const dir = fresh();
    const written = generateComponent('ui/user-card', dir);
    // With `/` on every system, as the command prints them
    expect(written).toEqual(['ui/user-card/user-card.component.ts', 'ui/user-card/user-card.component.css']);
    expect(readFileSync(join(dir, 'ui/user-card/user-card.component.ts'), 'utf8')).toBe(
      [
        "import { defineComponent, html } from 'thane';",
        "import styles from './user-card.component.css';",
        '',
        'export const UserCard = defineComponent(() => ({',
        '  template: html`<p>user-card works</p>`,',
        '  styles,',
        '}));',
        '',
      ].join('\n'),
    );
  });

  test('a name that is not lowercase words joined by hyphens is refused', () => {
    expect(() => componentFiles('x', 'UserCard')).toThrow(
      "[thane] A component's name is lowercase words joined by hyphens, like user-card: 'UserCard'",
    );
    expect(() => componentFiles('x', 'user_card')).toThrow('lowercase words joined by hyphens');
  });

  test('nothing is written over a file that exists, and nothing is written at all then', () => {
    const dir = fresh();
    mkdirSync(join(dir, 'card'));
    writeFileSync(join(dir, 'card/card.component.css'), 'mine');
    expect(() => generateComponent('card', dir)).toThrow(
      '[thane] These files exist already, and are left as they are: card/card.component.css',
    );
    expect(readFileSync(join(dir, 'card/card.component.css'), 'utf8')).toBe('mine');
    expect(existsSync(join(dir, 'card/card.component.ts'))).toBe(false);
  });
});

describe('thane init', () => {
  test("a project's files, its name from its folder", () => {
    const dir = join(fresh(), 'My App');
    const written = initProject(dir);
    expect(written).toEqual([
      'package.json',
      'tsconfig.json',
      '.gitignore',
      'index.html',
      'src/main.ts',
      'src/app/app.component.ts',
      'src/app/app.component.css',
      'src/app/app.store.ts',
      'AGENTS.md',
    ]);
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    expect(pkg.name).toBe('my-app');
    expect(pkg.scripts).toEqual({
      dev: 'thane dev',
      build: 'thane build --prod',
      serve: 'thane serve --prod',
      check: 'thane check',
    });
    expect(JSON.parse(readFileSync(join(dir, 'tsconfig.json'), 'utf8'))).toEqual({ extends: 'thane/tsconfig.json' });
    expect(readFileSync(join(dir, 'src/main.ts'), 'utf8')).toContain('mount(App);');
  });

  test('one store holds the state, and the app component shows and changes it', () => {
    const dir = join(fresh(), 'app');
    initProject(dir);
    expect(readFileSync(join(dir, 'src/app/app.store.ts'), 'utf8')).toBe(
      [
        "import { computed, signal } from 'thane';",
        '',
        '// A store is a module of signals. Every component that imports one follows it, and the functions that',
        '// change the state are here with it.',
        'export const count = signal(0);',
        'export const doubled = computed(() => count() * 2);',
        'export const increment = () => count(count() + 1);',
        '',
      ].join('\n'),
    );
    expect(readFileSync(join(dir, 'src/app/app.component.ts'), 'utf8')).toBe(
      [
        "import { defineComponent, html } from 'thane';",
        "import { count, doubled, increment } from './app.store.js';",
        "import styles from './app.component.css';",
        '',
        'export const App = defineComponent(() => ({',
        '  template: html`<main>',
        '    <h1>app</h1>',
        '    <button @click=${increment}>Clicked ${count()} times</button>',
        '    <p>Twice that is ${doubled()}</p>',
        '  </main>`,',
        '  styles,',
        '}));',
        '',
      ].join('\n'),
    );
  });

  test("the guide for agents is at the root: the package's AGENTS.md under a line that names its version", () => {
    const dir = join(fresh(), 'app');
    initProject(dir);
    const copy = readFileSync(join(dir, 'AGENTS.md'), 'utf8');
    const { version } = JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8'));
    const [first, blank, ...guide] = copy.split('\n');
    expect(first).toBe(
      `This guide is for Thane ${version}, the version \`thane init\` wrote it from; if the app uses a later one, ` +
        '`node_modules/thane/AGENTS.md` is its guide.',
    );
    expect(blank).toBe('');
    expect(guide.join('\n')).toBe(readFileSync(join(REPO, 'AGENTS.md'), 'utf8').replace(/\r\n/g, '\n'));
    expect(copy).toBe(projectGuide());
  });

  test('a folder that holds a file init would write is left alone', () => {
    const dir = fresh();
    writeFileSync(join(dir, 'package.json'), '{}');
    expect(() => initProject(dir)).toThrow('These files exist already, and are left as they are: package.json');
    expect(existsSync(join(dir, 'src'))).toBe(false);
  });

  test('the project passes thane check and builds, with the base tsconfig and the editor plugin', () => {
    const dir = join(fresh(), 'app');
    initProject(dir);
    mkdirSync(join(dir, 'node_modules'));
    symlinkSync(REPO, join(dir, 'node_modules', 'thane'), 'junction');
    const cli = join(REPO, 'dist', 'compiler', 'cli', 'thane.js');
    const check = spawnSync(process.execPath, [cli, 'check'], { cwd: dir, encoding: 'utf8' });
    expect(check.status).toBe(0);
    expect(check.stdout).toContain('Check passed.');
    const build = spawnSync(process.execPath, [cli, 'build', '--prod'], { cwd: dir, encoding: 'utf8' });
    expect(build.status).toBe(0);
    expect(readFileSync(join(dir, 'dist', 'index.html'), 'utf8')).toContain('<script type="module"');
    // What the built CLI writes is what this source writes: its guide is the one at the root of the package
    const again = join(dir, '..', 'again');
    const init = spawnSync(process.execPath, [cli, 'init', again], { cwd: dir, encoding: 'utf8' });
    expect(init.status).toBe(0);
    expect(init.stdout).toContain('Created 9 files in ');
    expect(init.stdout).toContain(
      'Next: bun install, then bun run dev. AGENTS.md is the guide to Thane for coding agents.',
    );
    expect(readFileSync(join(again, 'AGENTS.md'), 'utf8')).toBe(projectGuide());
    // tsc reads the extended config: its plugin, strict options and the project's own src
    const shown = spawnSync(process.execPath, [join(REPO, 'node_modules/typescript/bin/tsc'), '--showConfig'], {
      cwd: dir,
      encoding: 'utf8',
    });
    const config = JSON.parse(shown.stdout);
    expect(config.compilerOptions.plugins).toEqual([{ name: 'thane/ts-plugin' }]);
    expect(config.compilerOptions.strict).toBe(true);
    // ${configDir} is the project's folder
    expect(config.include.map((p: string) => p.replaceAll('\\', '/'))).toEqual([
      `${dir.replaceAll('\\', '/')}/src/**/*.ts`,
      `${dir.replaceAll('\\', '/')}/.thane/types/**/*.d.ts`,
    ]);
  }, 120_000);
});

describe('the CLI reads the words after init and generate', () => {
  test('init takes a folder; generate takes what and where', () => {
    expect(resolveCLIOptions(['init', 'my-app']).positionals).toEqual(['my-app']);
    expect(resolveCLIOptions(['generate', 'component', 'ui/card']).positionals).toEqual(['component', 'ui/card']);
    expect(resolveCLIOptions(['init']).positionals).toBeUndefined();
  });
});
