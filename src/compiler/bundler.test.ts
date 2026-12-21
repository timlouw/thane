/**
 * The bundler module by itself: what a plugin is given and what becomes of its errors, what a build writes and
 * removes, and when a watched build runs again. The builds of an app go through it in every build-through test.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import {
  BundleFailure,
  bundle,
  createBundler,
  formatMessages,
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
          notes: [],
          detail: undefined,
        },
        { text: 'No place', pluginName: '', location: null, notes: [], detail: undefined },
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
