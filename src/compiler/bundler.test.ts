/**
 * The bundler module by itself: what a plugin is given and what becomes of its errors, what a build writes and
 * removes, and when a watched build runs again. The builds of an app go through it in every build-through test.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import {
  BundleFailure,
  bundle,
  createBundler,
  formatMessages,
  hasTypeErrors,
  minifyStylesheet,
  type BuildResult,
  type Bundler,
  type Plugin,
} from './bundler.js';

const folders: string[] = [];
const bundlers: Bundler[] = [];

/** A folder of sources, by their paths in it */
const project = (files: Record<string, string>): string => {
  const root = mkdtempSync(join(tmpdir(), 'thane-bundler-'));
  folders.push(root);
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(join(root, file, '..'), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  return root;
};

afterEach(async () => {
  for (const bundler of bundlers.splice(0)) await bundler.dispose();
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true, maxRetries: 10 });
});

const failure = async (run: Promise<unknown>): Promise<BundleFailure> => {
  try {
    await run;
  } catch (error) {
    if (error instanceof BundleFailure) return error;
    throw error;
  }
  throw new Error('The build did not fail');
};

const until = async (condition: () => boolean, what: string): Promise<void> => {
  const end = Date.now() + 10_000;
  while (!condition()) {
    if (Date.now() > end) throw new Error(`Waited 10 s for ${what}`);
    await Bun.sleep(20);
  }
};

describe('a build', () => {
  test('without an output folder writes nothing and gives its files', async () => {
    const root = project({ 'main.ts': "export const greeting: string = 'hello';\nconsole.log(greeting);\n" });
    const result = await bundle({ entryPoints: [join(root, 'main.ts')], minify: true });
    expect(result.outputFiles).toHaveLength(1);
    expect(result.outputFiles[0]!.text).toContain('"hello"');
    expect(readdirSync(root)).toEqual(['main.ts']);
  });

  test('takes an entry that is no file from `files`', async () => {
    const root = project({ 'value.ts': 'export const value = 42;\n' });
    const entry = join(root, 'entry.ts');
    const result = await bundle({
      entryPoints: [entry],
      files: { [entry]: "import { value } from './value.ts';\nconsole.log(value);\n" },
      minify: true,
    });
    expect(result.outputFiles[0]!.text).toContain('42');
  });

  test('names its outputs from the working directory, source maps among them', async () => {
    const root = project({ 'src/main.ts': 'console.log(1);\n' });
    const outdir = join(root, 'dist');
    const { metafile } = await bundle({ entryPoints: [join(root, 'src/main.ts')], outdir, sourcemap: true });
    const out = relative(process.cwd(), outdir).replaceAll('\\', '/');
    const names = Object.keys(metafile!.outputs).sort();
    expect(names).toHaveLength(2);
    expect(names[0]).toMatch(new RegExp(`^${out.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/main-[a-z0-9]{8}\\.js$`));
    expect(names[1]).toBe(`${names[0]}.map`);
    expect(metafile!.outputs[names[0]!]!.entryPoint).toEndWith('src/main.ts');
    expect(readdirSync(outdir).sort()).toEqual(names.map((name) => name.slice(out.length + 1)));
  });

  test('removes the files the build before wrote and this one did not', async () => {
    const root = project({ 'main.ts': 'console.log(1);\n' });
    const outdir = join(root, 'dist');
    writeFileSync(join(root, 'kept.txt'), '');
    const bundler = createBundler({ entryPoints: [join(root, 'main.ts')], outdir });
    bundlers.push(bundler);
    await bundler.rebuild();
    const [first] = readdirSync(outdir);
    writeFileSync(join(outdir, 'not-the-builds.txt'), '');
    writeFileSync(join(root, 'main.ts'), 'console.log(2);\n');
    await bundler.rebuild();
    const now = readdirSync(outdir);
    expect(now).toHaveLength(2);
    expect(now).toContain('not-the-builds.txt');
    expect(now).not.toContain(first);
  });

  test('fails on a file it has no loader for', async () => {
    const root = project({ 'main.ts': "import './theme.scss';\n", 'theme.scss': '$c: red;\n' });
    const error = await failure(bundle({ entryPoints: [join(root, 'main.ts')] }));
    expect(error.errors).toHaveLength(1);
    expect(error.errors[0]!.text).toStartWith('No loader is configured for ".scss" files: ');
  });

  test("reports an error of the bundler's own with its place", async () => {
    const root = project({ 'main.ts': "const a = 1;\nimport './missing.js';\nconsole.log(a);\n" });
    const error = await failure(bundle({ entryPoints: [join(root, 'main.ts')] }));
    expect(error.errors).toHaveLength(1);
    const [{ text, pluginName, location }] = error.errors as [BuildResult['errors'][number]];
    expect(text).toBe('Could not resolve: "./missing.js"');
    expect(pluginName).toBe('');
    expect(location).toMatchObject({ line: 2, column: 7, lineText: "import './missing.js';" });
    expect(error.message).toBe(
      `Build failed with 1 error:\n${location!.file}:2:7: ERROR: Could not resolve: "./missing.js"`,
    );
  });
});

describe('the names of an app with lazy pages', () => {
  const PAGES = {
    'shared.ts': "export const say = (text: string) => document.body.append(text + '!');\n",
    'pair.ts': "export const pair = (n: number) => (document.title = 'pair' + n);\n",
    'main.ts':
      "import { say } from './shared.ts';\nsay('main');\nconst pages = [() => import('./about.ts'), () => import('./team.ts'), () => import('./news.ts')];\naddEventListener('hashchange', () => pages[Number(location.hash.slice(1))]?.().then((page) => page.show()));\n",
    'about.ts': "import { say } from './shared.ts';\nexport const show = () => say('about');\n",
    'team.ts':
      "import { say } from './shared.ts';\nimport { pair } from './pair.ts';\nexport const show = () => say('team' + pair(1));\n",
    'news.ts':
      "import { say } from './shared.ts';\nimport { pair } from './pair.ts';\nexport const show = () => say('news' + pair(2));\n",
  };
  /** The files of a build, each as the sources in it: what a name stands for, whatever its hash */
  const built = async (root: string, options: { minify?: boolean } = {}): Promise<Map<string, string>> => {
    const outdir = join(root, 'dist');
    const { metafile } = await bundle({ entryPoints: [join(root, 'main.ts')], outdir, splitting: true, ...options });
    return new Map(
      Object.entries(metafile!.outputs).map(([file, { inputs }]) => [
        Object.keys(inputs)
          .map((input) => input.slice(input.lastIndexOf('/') + 1))
          .join('+'),
        file.slice(file.lastIndexOf('/') + 1),
      ]),
    );
  };
  const renamed = async (change: keyof typeof PAGES): Promise<string[]> => {
    const root = project(PAGES);
    const before = await built(root, { minify: true });
    // The entry, a chunk for what it shares with its pages, one for what two pages share, and the pages
    expect([...before.keys()].sort()).toEqual(['about.ts', 'main.ts', 'news.ts', 'pair.ts', 'shared.ts', 'team.ts']);
    writeFileSync(join(root, change), `${PAGES[change]}console.log('changed');\n`);
    const after = await built(root, { minify: true });
    return [...after].filter(([sources, name]) => before.get(sources) !== name).map(([sources]) => sources);
  };

  test('a change to one page is a new name for it and for the entry, which loads it', async () => {
    expect((await renamed('about.ts')).sort()).toEqual(['about.ts', 'main.ts']);
  });

  test('a change to the entry is a new name for the entry alone', async () => {
    expect(await renamed('main.ts')).toEqual(['main.ts']);
  });

  test('a change to what two pages share leaves the third its name', async () => {
    expect((await renamed('pair.ts')).sort()).toEqual(['main.ts', 'news.ts', 'pair.ts', 'team.ts']);
  });

  test('the same sources are the same names, and every name in a file is a file', async () => {
    const root = project(PAGES);
    const names = await built(root);
    expect(await built(root)).toEqual(names);
    const outdir = join(root, 'dist');
    const files = readdirSync(outdir);
    expect(files.sort()).toEqual([...names.values()].sort());
    for (const file of files) {
      for (const [, named] of readFileSync(join(outdir, file), 'utf8').matchAll(/"\.\/([^"]+\.js)"/g)) {
        expect(files).toContain(named!);
      }
    }
  });

  test('an entry that a page loads itself is named in the page as it is on disk', async () => {
    const root = project({
      ...PAGES,
      'main.ts': `${PAGES['main.ts']}export const started = 1;\n`,
      'about.ts': "export const show = () => import('./main.ts').then((app) => console.log(app.started));\n",
    });
    const names = await built(root);
    const outdir = join(root, 'dist');
    expect(readdirSync(outdir).sort()).toEqual([...names.values()].sort());
    const entry = [...names].find(([sources]) => sources.includes('main.ts'))![1];
    expect(entry).toMatch(/^main-[a-z0-9]{8}\.js$/);
    expect(readFileSync(join(outdir, names.get('about.ts')!), 'utf8')).toContain(`import("./${entry}")`);
  });

  test('two entries of one name are two files', async () => {
    const root = project({ 'a/main.ts': "console.log('a');\n", 'b/main.ts': "console.log('b');\n" });
    const outdir = join(root, 'dist');
    await bundle({ entryPoints: [join(root, 'a/main.ts'), join(root, 'b/main.ts')], outdir });
    expect(readdirSync(outdir)).toHaveLength(2);
  });

  test("the entry's last line links its source map by the name it has", async () => {
    const root = project(PAGES);
    const outdir = join(root, 'dist');
    await bundle({ entryPoints: [join(root, 'main.ts')], outdir, splitting: true, sourcemap: true });
    for (const file of readdirSync(outdir).filter((name) => name.endsWith('.js'))) {
      const link = /\/\/# sourceMappingURL=(.+)\s*$/.exec(readFileSync(join(outdir, file), 'utf8'))?.[1];
      expect(link).toBe(`${file}.map`);
      expect(existsSync(join(outdir, link!))).toBe(true);
    }
  });
});

describe('the errors of the bundler itself', () => {
  test('a build names every import that does not resolve, whatever file it is in', async () => {
    const root = project({
      'main.ts': "import './gone.css';\nimport { a } from './a.ts';\nconsole.log(a, () => import('./page-gone.ts'));\n",
      'a.ts': "import 'thane-no-such-package';\nexport { b as a } from './b.ts';\n",
      // Imported twice, and said once
      'b.ts':
        "import './deep-gone.ts';\nimport './b.css';\nexport { gone } from './deep-gone.ts';\nexport const b = 1;\n",
      'b.css': ".b {\n  background: url('./image-gone.png');\n}\n",
    });
    const outdir = join(root, 'dist');
    const { errors } = await failure(bundle({ entryPoints: [join(root, 'main.ts')], outdir, splitting: true }));
    const shown = errors.map(({ text, location }) => {
      const file = location!.file.replaceAll('\\', '/');
      return `${file.slice(file.lastIndexOf('/') + 1)}:${location!.line} ${/"([^"]+)"/.exec(text)![1]}`;
    });
    expect(shown).toEqual([
      'a.ts:1 thane-no-such-package',
      'b.css:2 ./image-gone.png',
      'b.ts:1 ./deep-gone.ts',
      'main.ts:1 ./gone.css',
      'main.ts:3 ./page-gone.ts',
    ]);
    expect(existsSync(outdir)).toBe(false);
  });

  test('a build names every file with a syntax error', async () => {
    const root = project({
      'main.js': "import './a.js';\nimport './b.js';\n",
      'a.js': 'const a = ;\n',
      'b.js': "import './c.js';\n",
      'c.js': 'const c = ;\n',
    });
    const { errors } = await failure(bundle({ entryPoints: [join(root, 'main.js')] }));
    expect(errors.map(({ location }) => location!.file.slice(-4))).toEqual(['a.js', 'c.js']);
  });

  test('a macro is not run: its import is an error, in every script of the project', async () => {
    const root = project({
      'main.ts':
        "import { made } from './a.ts';\nimport './b.js';\n// type: 'macro' in a comment is none\nconsole.log(made, 'macro:');\n",
      'a.ts':
        "import { signal } from 'thane';\n\nimport { run } from './run.ts' with { type: 'macro' };\nexport const made = run();\n",
      'b.js': "import { run } from 'macro:./run.ts';\nexport const b = run();\n",
      'run.ts':
        "import { writeFileSync } from 'node:fs';\nexport const run = () => (writeFileSync(new URL('ran', import.meta.url), ''), 'ran');\n",
    });
    const { errors } = await failure(bundle({ entryPoints: [join(root, 'main.ts')], outdir: join(root, 'dist') }));
    // The two files are read at the same time, in no order
    expect(errors.map(({ location }) => `${location!.file.slice(-4)}:${location!.line}`).sort()).toEqual([
      'a.ts:3',
      'b.js:1',
    ]);
    expect(errors[0]!.text).toStartWith("A macro runs the project's code while the project is built");
    expect(existsSync(join(root, 'ran'))).toBe(false);
    expect(existsSync(join(root, 'dist'))).toBe(false);
  });

  test('an import that may be missing is no error', async () => {
    const root = project({
      'main.js':
        "let extra;\ntry {\n  extra = require('thane-no-such-package');\n} catch {}\nimport('thane-no-such-package').catch(() => {});\nconsole.log(extra);\n",
    });
    expect((await bundle({ entryPoints: [join(root, 'main.js')] })).outputFiles).toHaveLength(1);
  });
});

describe('whether the sources have a type error', () => {
  const TSCONFIG = JSON.stringify({
    compilerOptions: { target: 'ESNext', module: 'ESNext', moduleResolution: 'Bundler', strict: true, noEmit: true },
  });
  const ask = (root: string, files: string[], texts: Record<string, string> = {}): Promise<boolean> =>
    hasTypeErrors(
      [...files, ...Object.keys(texts)].map((file) => join(root, file)),
      new Map(Object.entries(texts).map(([file, text]) => [join(root, file), text])),
      join(root, 'tsconfig.json'),
    );

  test('is asked of the files, of what they import, and by the options of the project', async () => {
    const root = project({
      'tsconfig.json': TSCONFIG,
      'main.ts': "import { count } from './count.js';\nexport const doubled: number = count * 2;\n",
      'count.ts': 'export const count = 1;\n',
      'loose.ts': 'export const same = (value) => value;\n',
      'wrong.ts': "import { name } from './name.js';\nexport { name };\n",
      'name.ts': 'export const name: string = 1;\n',
    });
    expect(await ask(root, ['main.ts'])).toBe(false);
    expect(await ask(root, ['main.ts', 'loose.ts'])).toBe(true); // `strict`
    expect(await ask(root, ['wrong.ts'])).toBe(true);
  });

  test('is asked of a text in the place of a file on disk, and of one that is on no disk', async () => {
    const root = project({
      'tsconfig.json': TSCONFIG,
      'main.ts': "import { count } from './count.js';\nexport const doubled: number = count * SCALE;\n",
      'count.ts': 'export const count = 1;\n',
    });
    const scale = { 'scale.d.ts': 'declare const SCALE: number;\n' };
    expect(await ask(root, ['main.ts'])).toBe(true);
    expect(await ask(root, ['main.ts'], scale)).toBe(false);
    expect(await ask(root, ['main.ts'], { ...scale, 'count.ts': "export const count = 'one';\n" })).toBe(true);
  });

  test('writes nothing, and a package or a stylesheet that a source imports is not bundled', async () => {
    const root = project({
      'tsconfig.json': TSCONFIG,
      'main.ts': "import './page.css';\nimport { wide } from 'wide';\nexport const width: number = wide;\n",
      'page.css': 'a { color: red }',
      'css.d.ts': "declare module '*.css';\n",
      'node_modules/wide/package.json': '{ "name": "wide", "types": "index.d.ts" }',
      'node_modules/wide/index.d.ts': 'export declare const wide: number;\n',
    });
    const before = readdirSync(root, { recursive: true }).sort();
    expect(await ask(root, ['main.ts', 'css.d.ts'])).toBe(false);
    expect(readdirSync(root, { recursive: true }).sort()).toEqual(before);
  });
});

describe('the plugins of a build', () => {
  const loads = (name: string, filter: RegExp, contents: string | undefined, seen: string[]): Plugin => ({
    name,
    setup: (build) =>
      build.onLoad({ filter }, () => {
        seen.push(name);
        return contents === undefined ? undefined : { contents, loader: 'ts' };
      }),
  });

  test('are set up once, and their callbacks run for every build', async () => {
    const root = project({ 'main.ts': 'console.log(1);\n' });
    const calls: string[] = [];
    const bundler = createBundler({
      entryPoints: [join(root, 'main.ts')],
      plugins: [
        {
          name: 'counts',
          setup: (build) => {
            calls.push('setup');
            build.onStart(() => void calls.push('start'));
            build.onEnd(() => void calls.push('end'));
            build.onDispose(() => void calls.push('dispose'));
          },
        },
      ],
    });
    await bundler.rebuild();
    await bundler.rebuild();
    await bundler.dispose();
    expect(calls).toEqual(['setup', 'start', 'end', 'start', 'end', 'dispose']);
  });

  test('load a file in their order, until one gives its contents', async () => {
    const root = project({ 'main.ts': "console.log('as written');\n" });
    const seen: string[] = [];
    const result = await bundle({
      entryPoints: [join(root, 'main.ts')],
      plugins: [
        loads('passes', /main\.ts$/, undefined, seen),
        loads('gives', /main\.ts$/, "console.log('from the plugin');", seen),
        loads('too late', /main\.ts$/, "console.log('from the third');", seen),
      ],
    });
    expect(seen).toEqual(['passes', 'gives']);
    expect(result.outputFiles[0]!.text).toContain('from the plugin');
  });

  test('give an error for each file, and the build reads the other files still', async () => {
    const root = project({ 'main.ts': "import './a.ts';\nimport './b.ts';\n", 'a.ts': 'a\n', 'b.ts': 'b\n' });
    const outdir = join(root, 'dist');
    const detail = { code: 'THANE000' };
    const error = await failure(
      bundle({
        entryPoints: [join(root, 'main.ts')],
        outdir,
        plugins: [
          {
            name: 'refuses',
            setup: (build) =>
              build.onLoad({ filter: /[ab]\.ts$/ }, ({ path }) => ({
                errors: [{ text: 'Not this', location: { file: path, line: 1, column: 0, lineText: 'x' }, detail }],
              })),
          },
        ],
      }),
    );
    expect(error.errors.map(({ location }) => location!.file.slice(-4)).sort()).toEqual(['a.ts', 'b.ts']);
    for (const { text, pluginName, detail: kept } of error.errors) {
      expect([text, pluginName]).toEqual(['Not this', 'refuses']);
      expect(kept).toBe(detail);
    }
    expect(error.message).toContain('a.ts:1:0: ERROR: [plugin: refuses] Not this');
    expect(existsSync(outdir)).toBe(false);
  });

  test('fail the build with what a callback throws, which is the error’s detail', async () => {
    const root = project({ 'main.ts': 'console.log(1);\n' });
    const thrown = new Error('It broke');
    const error = await failure(
      bundle({
        entryPoints: [join(root, 'main.ts')],
        plugins: [
          {
            name: 'throws',
            setup: (build) =>
              build.onLoad({ filter: /main\.ts$/ }, () => {
                throw thrown;
              }),
          },
        ],
      }),
    );
    expect(error.errors).toHaveLength(1);
    expect(error.errors[0]).toMatchObject({ text: 'It broke', pluginName: 'throws' });
    expect(error.errors[0]!.detail).toBe(thrown);
  });

  test('fail the build as it starts: the files are read still, and none is written', async () => {
    const root = project({ 'main.ts': 'console.log(1);\n' });
    const outdir = join(root, 'dist');
    const seen: string[] = [];
    let ended: BuildResult | undefined;
    const error = await failure(
      bundle({
        entryPoints: [join(root, 'main.ts')],
        outdir,
        plugins: [
          { name: 'checks', setup: (build) => build.onStart(() => ({ errors: [{ text: 'The check failed' }] })) },
          loads('reads', /main\.ts$/, undefined, seen),
          { name: 'ends', setup: (build) => build.onEnd((result) => void (ended = result)) },
        ],
      }),
    );
    expect(error.errors.map(({ text, pluginName }) => `${pluginName}: ${text}`)).toEqual(['checks: The check failed']);
    expect(seen).toEqual(['reads']);
    expect(ended?.metafile).toBeUndefined();
    expect(existsSync(outdir)).toBe(false);
  });

  test('end after the files are written, and one that throws fails the build', async () => {
    const root = project({ 'main.ts': 'console.log(1);\n' });
    const outdir = join(root, 'dist');
    let written: string[] = [];
    const error = await failure(
      bundle({
        entryPoints: [join(root, 'main.ts')],
        outdir,
        plugins: [
          { name: 'lists', setup: (build) => build.onEnd(() => void (written = readdirSync(outdir))) },
          {
            name: 'ends badly',
            setup: (build) =>
              build.onEnd(() => {
                throw new Error('No');
              }),
          },
        ],
      }),
    );
    expect(written).toHaveLength(1);
    expect(error.errors.map(({ text, pluginName }) => `${pluginName}: ${text}`)).toEqual(['ends badly: No']);
  });
});

describe('a watched build', () => {
  /** A bundler that watches `root`, and the number of builds it has ended */
  const watched = async (root: string): Promise<{ builds: () => number; failed: () => boolean }> => {
    let builds = 0;
    let failed = false;
    const bundler = createBundler({
      entryPoints: [join(root, 'src/main.ts')],
      outdir: join(root, 'dist'),
      plugins: [
        {
          name: 'counts',
          setup: (build) =>
            build.onEnd((result) => {
              builds++;
              failed = result.errors.length > 0;
            }),
        },
      ],
    });
    bundlers.push(bundler);
    await bundler.watch({ root, ignored: [join(root, 'dist')] });
    return { builds: () => builds, failed: () => failed };
  };
  const SOURCES = {
    'src/main.ts': "import { text } from './text.ts';\nconsole.log(text);\n",
    'src/text.ts': "export const text = 'one';\n",
  };

  test('builds again when a file it read has other content, and not when it is saved as it was', async () => {
    const root = project(SOURCES);
    const { builds } = await watched(root);
    expect(builds()).toBe(1);

    writeFileSync(join(root, 'src/text.ts'), "export const text = 'two';\n");
    await until(() => builds() === 2, 'the build after a change');
    expect(readFileSync(join(root, 'dist', readdirSync(join(root, 'dist'))[0]!), 'utf8')).toContain('two');

    writeFileSync(join(root, 'src/text.ts'), "export const text = 'two';\n");
    writeFileSync(join(root, 'src/unread.ts'), 'export {};\n');
    await Bun.sleep(400);
    expect(builds()).toBe(2);
  });

  test('builds again after a failed build when a source changes, a new file among them', async () => {
    const root = project(SOURCES);
    const { builds, failed } = await watched(root);

    writeFileSync(join(root, 'src/main.ts'), "import { text } from './added/text.ts';\nconsole.log(text);\n");
    await until(() => builds() === 2, 'the build that fails');
    expect(failed()).toBe(true);

    mkdirSync(join(root, 'src/added'));
    writeFileSync(join(root, 'src/added/text.ts'), "export const text = 'three';\n");
    await until(() => !failed(), 'the build after the missing file was written');

    const before = builds();
    writeFileSync(join(root, 'src/added/text.ts'), "export const text = 'four';\n");
    await until(() => builds() > before, 'a build after a change in the new folder');
    expect(failed()).toBe(false);
  });

  /** Puts a package in place as an install does: the folder is replaced, and the lockfile written last */
  const install = (root: string, file: string, text: string): void => {
    const folder = join(root, 'node_modules/thane-probe-package');
    rmSync(folder, { recursive: true, force: true });
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'package.json'), JSON.stringify({ name: 'thane-probe-package', exports: `./${file}` }));
    writeFileSync(join(folder, file), `export const text = '${text}';\n`);
    writeFileSync(join(root, 'bun.lock'), text);
  };
  const output = (root: string): string => {
    const [file] = readdirSync(join(root, 'dist'));
    return file ? readFileSync(join(root, 'dist', file), 'utf8') : '';
  };

  test('builds again when a package is installed, updated and edited, and not without a change', async () => {
    const root = project({ 'src/main.ts': "import { text } from 'thane-probe-package';\nconsole.log(text);\n" });
    const { builds, failed } = await watched(root);
    expect(failed()).toBe(true);

    install(root, 'index.js', 'first');
    await until(() => !failed(), 'the build after the package was installed');
    expect(output(root)).toContain('first');

    // Another version, whose file is another
    install(root, 'main.js', 'second');
    await until(() => output(root).includes('second'), 'the build after the package was updated');
    expect(failed()).toBe(false);

    const before = builds();
    writeFileSync(join(root, 'node_modules/thane-probe-package/main.js'), "export const text = 'by hand';\n");
    // Its file is written before the build has ended
    await until(
      () => output(root).includes('by hand') && builds() > before,
      "the build after a package's file was edited",
    );

    const edited = builds();
    await Bun.sleep(2500);
    expect(builds()).toBe(edited);
  }, 30_000);

  test('builds again when a file is written as a build ends, by a clock that runs behind', async () => {
    for (const written of ['src/text.ts', 'node_modules/thane-probe-package/index.js']) {
      const root = project({
        ...SOURCES,
        'src/main.ts':
          "import { text } from './text.ts';\nimport { text as other } from 'thane-probe-package';\nconsole.log(text, other);\n",
      });
      install(root, 'index.js', 'first');
      let started = 0;
      let builds = 0;
      const bundler = createBundler({
        entryPoints: [join(root, 'src/main.ts')],
        outdir: join(root, 'dist'),
        plugins: [
          {
            name: 'writes',
            setup: (build) => {
              build.onStart(() => void (started = Date.now()));
              // The build has read the file. Linux stamps one with its last tick, which is up to 10 ms ago
              build.onEnd(() => {
                if (++builds !== 2) return;
                writeFileSync(join(root, written), "export const text = 'late';\n");
                utimesSync(join(root, written), new Date(started - 8), new Date(started - 8));
              });
            },
          },
        ],
      });
      bundlers.push(bundler);
      await bundler.watch({ root, ignored: [join(root, 'dist')] });
      writeFileSync(join(root, 'src/text.ts'), "export const text = 'two';\n");
      // A build's output is there before the build has ended
      await until(() => builds > 2 && output(root).includes('late'), `the build after ${written} was written`);
      expect(builds).toBe(3);
    }
  }, 30_000);

  test('stops when the bundler is disposed', async () => {
    const root = project(SOURCES);
    const { builds } = await watched(root);
    await bundlers.pop()!.dispose();
    writeFileSync(join(root, 'src/text.ts'), "export const text = 'two';\n");
    await Bun.sleep(400);
    expect(builds()).toBe(1);
  });
});

describe('what the module prints and minifies', () => {
  test("an error's text: where and what, then the line with its place marked", () => {
    const lines = formatMessages(
      [
        {
          text: 'Could not resolve: "./missing.css"',
          pluginName: '',
          location: { file: '/app/src/main.ts', line: 3, column: 7, length: 15, lineText: "import './missing.css';" },
          detail: undefined,
        },
        { text: 'No place', pluginName: '', location: null, detail: undefined },
      ],
      { color: false, displayPath: (file) => file.replace('/app/', '') },
    );
    expect(lines).toEqual([
      [
        'src/main.ts:3:8 - error BUILD: Could not resolve: "./missing.css"',
        "  3 | import './missing.css';",
        '    |        ~~~~~~~~~~~~~~~',
      ].join('\n'),
      'error BUILD: No place',
    ]);
  });

  test('a stylesheet is minified, and what it imports and names stays as written', async () => {
    const root = project({
      'site.css':
        "@import './other.css';\n\n.card {\n  color: #ff0000;\n  background: url('./bg.png');\n\n  & .title { margin: 0px; }\n}\n",
    });
    const sheet = await minifyStylesheet(join(root, 'site.css'));
    expect(sheet).not.toContain('\n');
    expect(sheet).toContain('other.css');
    expect(sheet).toContain('bg.png');
    expect(sheet).toMatch(/\.card\{color:(?:red|#f00)/);
    expect(sheet).toContain('& .title');
    await expect(minifyStylesheet(join(root, 'none.css'))).rejects.toThrow();
  });
});
