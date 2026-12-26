import { describe, expect, test } from 'bun:test';
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { createBundler, type PluginBuild } from '../../bundler.js';
import { runBuild } from '../../cli/build.js';
import { createTempProject, createTestBuildConfig, removeTempProject } from '../../testing/build-project.js';
import { createBuildContext } from '../../utils/index.js';
import { PostBuildPlugin } from './post-build-processor.js';

const APP = `
import { defineComponent, mount } from 'thane';

export const App = defineComponent(() => ({
  template: html\`<div>x</div>\`,
}));
mount(App);
`;

const ENTRY_SCRIPT = /<script type="module" src="\/main-[a-z0-9]+\.js"><\/script>/;

describe('Entry script injection', () => {
  test('an absolute entry path (as a config file produces) still gets its script tag', async () => {
    const project = await createTempProject(APP);
    try {
      await runBuild(createTestBuildConfig(project, { strictTypeCheck: false }));
      expect(await readFile(join(project.outDir, 'index.html'), 'utf8')).toMatch(ENTRY_SCRIPT);
    } finally {
      await removeTempProject(project);
    }
  });

  test('a relative entry path (as a CLI flag produces) gets its script tag', async () => {
    const project = await createTempProject(APP);
    try {
      const entry = `./${relative(process.cwd(), project.entryPath).replace(/\\/g, '/')}`;
      await runBuild(createTestBuildConfig(project, { entryPoints: [entry], strictTypeCheck: false }));
      expect(await readFile(join(project.outDir, 'index.html'), 'utf8')).toMatch(ENTRY_SCRIPT);
    } finally {
      await removeTempProject(project);
    }
  });
});

describe('the public folder', () => {
  test('its files are copied to the root of the output; its index.html is not, the built one stays', async () => {
    const project = await createTempProject(APP, {
      'public/robots.txt': 'User-agent: *',
      'public/.well-known/security.txt': 'Contact: x',
      'public/index.html': '<p>not the app</p>',
    });
    const warnings: string[] = [];
    const warn = console.warn;
    console.warn = (...args: unknown[]) => warnings.push(args.join(' '));
    try {
      await runBuild(
        createTestBuildConfig(project, { publicInputDir: join(project.root, 'public'), strictTypeCheck: false }),
      );
      expect(await readFile(join(project.outDir, 'robots.txt'), 'utf8')).toBe('User-agent: *');
      expect(await readFile(join(project.outDir, '.well-known', 'security.txt'), 'utf8')).toBe('Contact: x');
      expect(await readFile(join(project.outDir, 'index.html'), 'utf8')).toMatch(ENTRY_SCRIPT);
      expect(warnings.join(' ')).toContain('index.html is not copied');
    } finally {
      console.warn = warn;
      await removeTempProject(project);
    }
  });
});

describe('a public file with the name of a script', () => {
  test('is not copied over it', async () => {
    const project = await createTempProject(APP, { 'public/main.js': 'not the app', 'public/other.js': 'other' });
    try {
      await runBuild(
        createTestBuildConfig(project, { publicInputDir: join(project.root, 'public'), hashFileNames: false }),
      );
      expect(await readFile(join(project.outDir, 'main.js'), 'utf8')).not.toContain('not the app');
      expect(await readFile(join(project.outDir, 'other.js'), 'utf8')).toBe('other');
    } finally {
      await removeTempProject(project);
    }
  });
});

describe('an index.html and its </head>', () => {
  const build = async (html: string): Promise<string> => {
    const project = await createTempProject(APP, { 'index.html': html });
    try {
      await runBuild(createTestBuildConfig(project));
      return await readFile(join(project.outDir, 'index.html'), 'utf8');
    } finally {
      await removeTempProject(project);
    }
  };

  test('is read in any case', async () => {
    expect(await build('<!DOCTYPE HTML><HTML><HEAD></HEAD><BODY></BODY></HTML>')).toMatch(ENTRY_SCRIPT);
  });

  test('is needed: the script would have no place', async () => {
    await expect(build('<!doctype html><title>t</title><div id="app"></div>')).rejects.toThrow(
      /index\.html has no <\/head>/,
    );
  });
});

describe('an edited index.html is rendered like the built one', () => {
  const SOURCE_HTML =
    '<!doctype html>\n<html>\n  <head>\n    <!-- a note -->\n    <title>t</title>\n  </head>\n  <body>\n    <div id="app"></div>\n  </body>\n</html>\n';

  /** Run the plugin's onEnd for one built entry, edit index.html, and return both renders. */
  const renderBeforeAndAfterEdit = async (isProd: boolean) => {
    const project = await createTempProject(APP, {
      'index.html': SOURCE_HTML,
      'dist/main-ABC123.js': 'console.log(1);',
    });
    const { root, outDir, htmlPath, entryPath } = project;
    const outputHtml = join(outDir, 'index.html');
    const hooks: { end?: (result: unknown) => Promise<void>; dispose?: () => void } = {};
    const plugin = PostBuildPlugin({
      ...createTestBuildConfig(project, { serve: true, isProd, port: 0, emptyOutDir: false }),
      buildContext: await createBuildContext(root),
    });
    void plugin.setup({
      onStart: () => {},
      onEnd: (callback: (result: unknown) => Promise<void>) => (hooks.end = callback),
      onDispose: (callback: () => void) => (hooks.dispose = callback),
    } as unknown as PluginBuild);
    const info = console.info;
    console.info = () => {};
    try {
      await hooks.end!({
        metafile: { inputs: {}, outputs: { [join(outDir, 'main-ABC123.js')]: { bytes: 15, entryPoint: entryPath } } },
      });
      const built = await readFile(outputHtml, 'utf8');
      await writeFile(htmlPath, SOURCE_HTML.replace('<title>t</title>', '<title>t</title>\n    <meta name="edited">'));
      let edited = built;
      for (let i = 0; i < 100 && !edited.includes('edited'); i++) {
        await Bun.sleep(50);
        edited = await readFile(outputHtml, 'utf8');
      }
      return { built, edited };
    } finally {
      hooks.dispose?.();
      console.info = info;
      await removeTempProject(project);
    }
  };

  test('thane serve --prod: the output stays minified', async () => {
    const { built, edited } = await renderBeforeAndAfterEdit(true);
    expect(built).not.toContain('\n');
    expect(built).not.toContain('a note');
    expect(edited).toBe(built.replace('<title>t</title>', '<title>t</title><meta name="edited">'));
  }, 20000);

  test('thane dev: the output keeps the relay script, and is not minified', async () => {
    const { built, edited } = await renderBeforeAndAfterEdit(false);
    expect(built).toContain('/__thane-browser-events');
    expect(built).toContain('\n    <!-- a note -->');
    expect(edited).toBe(built.replace('<title>t</title>', '<title>t</title>\n    <meta name="edited">'));
  }, 20000);
});

describe('a build that is served', () => {
  test('is on until the next one succeeds: a build that fails takes nothing away', async () => {
    const table = (about: string): string => `
import { defineRoutes } from 'thane/router';
export default defineRoutes({
  '/': { component: () => import('./page.js').then((m) => m.Page) },
  ${about}
  notFound: { component: () => import('./page.js').then((m) => m.Page) },
});
`;
    const about = "'/about': { component: () => import('./page.js').then((m) => m.Page), meta: { title: 'About' } },";
    const page =
      "import { defineComponent, html } from 'thane';\nexport const Page = defineComponent(() => html`<p>one</p>`);\n";
    const project = await createTempProject(
      "import { mount } from 'thane';\nimport routes from './routes.js';\nmount(routes);\n",
      {
        'src/routes.ts': table(about),
        'src/page.ts': page,
      },
    );
    const { outDir, root } = project;
    // What an earlier build left goes with the first build
    await mkdir(join(outDir, 'old'), { recursive: true });
    await writeFile(join(outDir, 'old', 'index.html'), 'old');
    const config = createTestBuildConfig(project, { isProd: true, serve: true, port: 0 });
    const plugin = PostBuildPlugin({ ...config, buildContext: await createBuildContext(root) });
    let ended = 0;
    let failed = false;
    const bundler = createBundler({
      entryPoints: [project.entryPath],
      outdir: outDir,
      plugins: [
        plugin,
        {
          name: 'ends',
          setup: (build) =>
            void build.onEnd(({ errors }) => {
              ended++;
              failed = errors.length > 0;
            }),
        },
      ],
    });
    /** Writes `text` into `file` and waits for the build after it, looking all the while whether the site is there */
    const write = async (file: string, text: string): Promise<boolean> => {
      const before = ended;
      await writeFile(join(root, file), text);
      let on = true;
      for (let i = 0; i < 2000 && ended === before; i++) {
        on &&= existsSync(join(outDir, 'index.html'));
        await Bun.sleep(5);
      }
      return on;
    };
    const info = console.info;
    console.info = () => {};
    try {
      await bundler.watch({ root, ignored: [outDir] });
      expect(existsSync(join(outDir, 'old'))).toBe(false);
      const files = readdirSync(outDir, { recursive: true }).sort();
      expect(files).toContain(join('about', 'index.html'));

      expect(await write('src/page.ts', "import './gone.js';")).toBe(true);
      expect(failed).toBe(true);
      expect(readdirSync(outDir, { recursive: true }).sort()).toEqual(files);

      expect(await write('src/page.ts', page.replace('one', 'two'))).toBe(true);
      expect(failed).toBe(false);
      const js = readdirSync(outDir).filter((file) => file.endsWith('.js'));
      expect(js.length).toBe(files.filter((file) => String(file).endsWith('.js')).length);
      expect((await Promise.all(js.map((file) => readFile(join(outDir, file), 'utf8')))).join()).toContain('two');

      // The page of a route that is gone goes with it
      expect(await write('src/routes.ts', table(''))).toBe(true);
      expect(existsSync(join(outDir, 'about', 'index.html'))).toBe(false);
    } finally {
      console.info = info;
      await bundler.dispose();
      await removeTempProject(project);
    }
  }, 60_000);
});
