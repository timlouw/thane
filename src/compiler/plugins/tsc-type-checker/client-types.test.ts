/**
 * `.css` imports under Thane's own type check. The type sync writes
 * `.thane/types/client.d.ts`, and the check always adds `.thane/types/**` to the program, so a
 * project type-checks a `.css` import without naming `thane/client` anywhere.
 *
 * That file used to be a copy of the package's client.d.ts (`declare module '*.css'`). Any
 * other way of including the package file then put the declaration in the program twice, and the
 * check failed with TS2300 (duplicate identifier) unless the project set skipLibCheck: the
 * documented setup, `"types": ["thane/client"]` (docs/getting-started.md), and a
 * `/// <reference path>` in the `thane` declarations. Now the generated file is one
 * `/// <reference path>` to the package's client.d.ts, so the declaration exists once.
 *
 * A `types` entry resolves only from an installed package, so the documented setup is stood in for
 * here by a tsconfig that includes the package's client.d.ts itself; the installed-package case is
 * covered by scripts/check-exports.ts.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import {
  buildAndReadJs,
  createTempProject,
  PROD_BUILD,
  removeTempProject,
  runTypeCheck,
  type TempProject,
} from '../../testing/build-project.js';

const tsconfig = (extra: Record<string, unknown>, include: string[] = []) =>
  JSON.stringify({
    compilerOptions: {
      target: 'ESNext',
      module: 'ESNext',
      moduleResolution: 'Bundler',
      strict: true,
      noEmit: true,
      lib: ['ESNext', 'DOM'],
      ...extra,
    },
    include: ['./src/**/*.ts', ...include],
  });

const MAIN = [
  "import { signal } from 'thane';",
  "import styles from './x.css';",
  'export const css: string = styles;',
  'export const n = signal(1);',
  '',
].join('\n');

let project: TempProject | null = null;

afterEach(async () => {
  if (project) await removeTempProject(project);
  project = null;
});

/** The strict type check on a project importing `thane` and a stylesheet; returns the outcome and TS codes. */
const typecheck = async (compilerOptions: Record<string, unknown>, include: string[] = [], main = MAIN) => {
  project = await createTempProject(main, {
    'src/x.css': '.a { color: red; }\n',
    'tsconfig.json': tsconfig(compilerOptions, include),
  });
  const output: string[] = [];
  const saved = { log: console.log, error: console.error, warn: console.warn };
  console.log = () => {};
  console.warn = () => {};
  console.error = (...a: unknown[]) => output.push(a.map(String).join(' '));
  let outcome = 'resolved';
  try {
    await runTypeCheck({ strict: true, projectRoot: project.root });
  } catch (error) {
    outcome = `rejected: ${error instanceof Error ? error.message : String(error)}`;
  } finally {
    Object.assign(console, saved);
  }
  return { outcome, codes: [...new Set(output.join('\n').match(/TS\d{4}/g) ?? [])] };
};

describe('.css imports in the type check', () => {
  test('type-check with no thane/client in the tsconfig and without skipLibCheck', async () => {
    // types: [] keeps the repository's own @types (bun, node) out of this program
    expect(await typecheck({ types: [] })).toEqual({ outcome: 'resolved', codes: [] });
  }, 60000);

  test("the package's client.d.ts included by the tsconfig as well, without skipLibCheck", async () => {
    // What `"types": ["thane/client"]` does from an installed package: the same file, named once more.
    // Temp projects live one level below the repository root, where client.d.ts is.
    expect(await typecheck({ types: [] }, ['../client.d.ts'])).toEqual({ outcome: 'resolved', codes: [] });
  }, 60000);
});

describe('the environment an app was built in, on `import.meta.env`', () => {
  const reads = (type: string) =>
    ["import { signal } from 'thane';", `export const api = signal<${type}>(import.meta.env.THANE_API_URL);`, ''].join(
      '\n',
    );

  test('a variable is a string, or undefined when it was not set', async () => {
    expect(await typecheck({ types: [] }, [], reads('string | undefined'))).toEqual({ outcome: 'resolved', codes: [] });
    await removeTempProject(project!);
    expect((await typecheck({ types: [] }, [], reads('string'))).codes).toContain('TS2345');
  }, 60000);

  test("beside Bun's own types, which have an `import.meta.env` too", async () => {
    const bun = await typecheck({ types: ['bun'], skipLibCheck: true }, [], reads('string | undefined'));
    expect(bun).toEqual({ outcome: 'resolved', codes: [] });
  }, 60000);

  test('its value is in the bundle, and one that is not set is undefined: a browser has no import.meta.env', async () => {
    const define = { 'import.meta.env': '{}', 'import.meta.env.THANE_SET': '"here"' };
    const js = await buildAndReadJs(
      "console.log(import.meta.env.THANE_SET ?? 'none', import.meta.env.THANE_UNSET ?? 'fallback');\n",
      { config: { ...PROD_BUILD, dropConsole: false, define } },
    );
    expect(js).toContain('here');
    expect(js).not.toContain('import.meta');
    const printed: unknown[] = [];
    new Function('console', js)({ log: (...values: unknown[]) => printed.push(...values) });
    expect(printed).toEqual(['here', 'fallback']);
  }, 60000);
});
