/**
 * A production build writes each static route's own index.html with the route's head, for crawlers and
 * link-preview bots that do not run JavaScript, and leaves the head renderer out of an app whose routes
 * set nothing but titles. Each page names the scripts its route needs, for the browser to fetch at once
 * (module-preloads.ts).
 */
import { describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { runBuild } from '../../cli/build.js';
import {
  PROD_BUILD,
  createTempProject,
  createTestBuildConfig,
  readBuiltJs,
  removeTempProject,
} from '../../testing/build-project.js';

const MAIN = `
import { mount } from 'thane';
import Routes from './routes.js';

mount(Routes);
`;

const PAGE = `
import { defineComponent } from 'thane';

export const Page = defineComponent(() => ({ template: html\`<p>page</p>\` }));
`;

const routes = (entries: string, options = ''): string => `
import { defineRoutes, metaName } from 'thane/router';

export default defineRoutes({
${entries}
  notFound: { component: () => import('./page.js').then((m) => m.Page), meta: { title: 'Missing' } },
}${options});
`;

const route = (path: string, meta: string): string =>
  `  '${path}': { component: () => import('./page.js').then((m) => m.Page), meta: ${meta} },`;

describe('route pages in a production build', () => {
  test("every static route gets its own index.html with its head; / is the root's", async () => {
    const project = await createTempProject(MAIN, {
      'src/routes.ts': routes(
        [
          route('/', "{ description: 'The home page' }"),
          route('/about', "{ title: 'About', author: 'Ada', image: '/og.png' }"),
          route('/users/:id', "{ title: 'User' }"),
        ].join('\n'),
        ", { meta: { siteUrl: 'https://example.com', title: 'Example', titleTemplate: '%s | Example' }, customMeta: { author: metaName('author') } }",
      ),
      'src/page.ts': PAGE,
    });
    try {
      await runBuild(createTestBuildConfig(project, { strictTypeCheck: false, ...PROD_BUILD }));
      const read = (file: string) => readFile(join(project.outDir, file), 'utf8');
      const index = await read('index.html');
      expect(index).toContain('<title>Example</title>');
      expect(index).toContain('<meta name="description" content="The home page">');
      expect(index).toContain('<link rel="canonical" href="https://example.com/">');
      const about = await read('about/index.html');
      expect(about).toContain('<title>About | Example</title>');
      expect(about).toContain('<meta property="og:image" content="https://example.com/og.png">');
      expect(about).toContain('<meta name="twitter:card" content="summary_large_image">');
      expect(about).toContain('<meta name="author" content="Ada">');
      // The same page otherwise: the entry script is there
      expect(about).toMatch(/<script type="module" src="\/main-[A-Z0-9]+\.js"><\/script>/);
      // A route with parameters has no page of its own; notFound neither
      expect(existsSync(join(project.outDir, 'users'))).toBe(false);
      // The head renderer is in the bundle
      expect(await readBuiltJs(project.outDir)).toContain('og:site_name');
    } finally {
      await removeTempProject(project);
    }
  }, 30000);

  test('a page is written with what its route gives, whatever the text holds', async () => {
    const project = await createTempProject(MAIN, {
      'src/routes.ts': routes(
        route('/offer', "{ title: 'Save $$ and $& today', jsonLd: { name: '<!--<script>', note: '</script>' } }"),
        ", { meta: { title: 'Example', titleTemplate: '%s | Example' } }",
      ),
      'src/page.ts': PAGE,
    });
    try {
      await runBuild(createTestBuildConfig(project, { strictTypeCheck: false, base: '/a&b/', ...PROD_BUILD }));
      const offer = await readFile(join(project.outDir, 'offer', 'index.html'), 'utf8');
      expect(offer).toContain('<title>Save $$ and $&amp; today | Example</title>');
      // The structured data cannot end its element, nor keep it open over the scripts that follow
      expect(offer).toContain(
        '<script type="application/ld+json">{"name":"\\u003c!--\\u003cscript>","note":"\\u003c/script>"}</script>',
      );
      // The addresses of the scripts, as the text of an attribute
      expect(offer).toMatch(/<script type="module" src="\/a&amp;b\/main-[A-Z0-9]+\.js"><\/script>/);
    } finally {
      await removeTempProject(project);
    }
  }, 30000);

  test('an app whose routes set nothing but titles: the head renderer is left out, the titles are written', async () => {
    const project = await createTempProject(MAIN, {
      'src/routes.ts': routes([route('/', "{ title: 'Home' }"), route('/about', "{ title: 'About' }")].join('\n')),
      'src/page.ts': PAGE,
    });
    try {
      await runBuild(createTestBuildConfig(project, { strictTypeCheck: false, ...PROD_BUILD }));
      expect(await readBuiltJs(project.outDir)).not.toContain('og:site_name');
      expect(await readFile(join(project.outDir, 'about', 'index.html'), 'utf8')).toContain('<title>About</title>');
    } finally {
      await removeTempProject(project);
    }
  }, 30000);

  test("each page names its route's scripts before the entry, and the root index.html those of /", async () => {
    const page = (name: string): string =>
      `import { defineComponent, html, signal } from 'thane';\n` +
      `const shown = signal('${name}');\n` +
      `export const ${name} = defineComponent(() => html\`<p>\${shown()}</p>\`);\n`;
    const lazy = (name: string): string => `() => import('./${name.toLowerCase()}.js').then((m) => m.${name})`;
    const project = await createTempProject(MAIN, {
      'src/routes.ts': [
        "import { defineRoutes } from 'thane/router';",
        'export default defineRoutes({',
        `  '/': { component: ${lazy('Home')}, meta: { title: 'Home' } },`,
        `  '/about': { component: ${lazy('About')}, meta: { title: 'About' } },`,
        "  '/old': { redirectTo: '/' },",
        `  notFound: { component: ${lazy('Home')} },`,
        '});',
      ].join('\n'),
      'src/home.ts': page('Home'),
      'src/about.ts': page('About'),
    });
    try {
      await runBuild(createTestBuildConfig(project, { strictTypeCheck: false, ...PROD_BUILD }));
      const read = (file: string) => readFile(join(project.outDir, file), 'utf8');
      const named = async (file: string): Promise<string[]> =>
        [...(await read(file)).matchAll(/<link rel="modulepreload" href="\/([^"]+)">/g)].map((match) => match[1]!);
      const [index, about, old] = [
        await named('index.html'),
        await named('about/index.html'),
        await named('old/index.html'),
      ];
      // A redirect has no component: its page names what the entry imports, which every page names first
      expect(old.length).toBeGreaterThan(0);
      expect(index.slice(0, old.length)).toEqual(old);
      expect(about.slice(0, old.length)).toEqual(old);
      // Then the file of the route's own component, and no other route's
      expect(index.slice(old.length).filter((file) => /^(home|about)-/.test(file))).toEqual([
        expect.stringMatching(/^home-[A-Z0-9]+\.js$/),
      ]);
      expect(about.slice(old.length).filter((file) => /^(home|about)-/.test(file))).toEqual([
        expect.stringMatching(/^about-[A-Z0-9]+\.js$/),
      ]);
      // Every file named is one the build wrote, named once, and none is the entry
      for (const files of [index, about]) {
        expect(new Set(files).size).toBe(files.length);
        for (const file of files) {
          expect(existsSync(join(project.outDir, file))).toBe(true);
          expect(file).not.toMatch(/^main-/);
        }
      }
      // The links stand together, before the entry script
      expect(await read('about/index.html')).toMatch(
        /(<link rel="modulepreload" href="\/[^"]+">)+<script type="module" src="\/main-[A-Z0-9]+\.js"><\/script>/,
      );
    } finally {
      await removeTempProject(project);
    }
  }, 30000);

  test('an app of one file names no script but its entry, in production too', async () => {
    const project = await createTempProject(
      "import { defineComponent, html, mount } from 'thane';\nconst App = defineComponent(() => html`<p>one</p>`);\nmount(App);\n",
    );
    try {
      await runBuild(createTestBuildConfig(project, { strictTypeCheck: false, ...PROD_BUILD }));
      expect(await readFile(join(project.outDir, 'index.html'), 'utf8')).not.toContain('modulepreload');
    } finally {
      await removeTempProject(project);
    }
  }, 30000);

  test('a development build writes no route pages, and keeps the head renderer', async () => {
    const project = await createTempProject(MAIN, {
      'src/routes.ts': routes([route('/', "{ title: 'Home' }"), route('/about', "{ title: 'About' }")].join('\n')),
      'src/page.ts': PAGE,
    });
    try {
      await runBuild(createTestBuildConfig(project, { strictTypeCheck: false }));
      expect(existsSync(join(project.outDir, 'about'))).toBe(false);
      expect(await readBuiltJs(project.outDir)).toContain('og:site_name');
      expect(await readFile(join(project.outDir, 'index.html'), 'utf8')).not.toContain('modulepreload');
    } finally {
      await removeTempProject(project);
    }
  }, 30000);
});
