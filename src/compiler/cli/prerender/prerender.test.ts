/**
 * `thane build --prerender` on the build's side: which browser it uses, which file of the output a path is, that a
 * build fails with a message when its browser cannot be started, and what the build does with a page that would
 * stop it or reach past it (these open the machine's browser, and are skipped where there is none). What the
 * prerendered pages do in a browser is e2e/tests/prerender.spec.ts.
 */
import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BROWSER_VARIABLE, findBrowser, NO_BROWSER } from './browser.js';
import { pageScript } from './page.js';
import { fileAt, prerender, type PrerenderPage } from './prerender.js';
import { readFile, writeFile } from 'node:fs/promises';
import { createBundler } from '../../bundler.js';
import { PostBuildPlugin } from '../../plugins/post-build-processor/post-build-processor.js';
import { runBuild } from '../build.js';
import type { BuildConfig } from '../types.js';
import { createBuildContext, logger } from '../../utils/index.js';
import {
  createTempProject,
  createTestBuildConfig,
  readBuiltJs,
  removeTempProject,
} from '../../testing/build-project.js';

describe('the browser a prerender uses', () => {
  const none = () => false;

  test('the one THANE_BROWSER names, before any that is installed', () => {
    expect(findBrowser({ [BROWSER_VARIABLE]: '/opt/own/chrome' }, 'linux', () => true)).toBe('/opt/own/chrome');
  });

  test('THANE_BROWSER is the whole path of a program of this machine: no name, none in the project, no other machine’s', () => {
    const named = (browser: string) => () =>
      findBrowser({ [BROWSER_VARIABLE]: browser }, 'linux', () => true, tmpdir());
    const message = 'give it the whole path of a browser installed on this machine, outside the project.';
    for (const browser of [
      'chrome',
      './tools/chrome',
      '../chrome',
      join(tmpdir(), 'tools', 'chrome'),
      '//server/share/chrome.exe',
      '\\\\server\\share\\chrome.exe',
    ]) {
      expect(named(browser)).toThrow(message);
    }
    expect(named(join(tmpdir(), '..', 'chrome'))()).toBe(join(tmpdir(), '..', 'chrome'));
  });

  test('on Windows: Chrome, then Edge, then Chromium, in the program folders', () => {
    const env = {
      'PROGRAMFILES': 'C:\\Program Files',
      'PROGRAMFILES(X86)': 'C:\\Program Files (x86)',
      'LOCALAPPDATA': 'C:\\Users\\a\\AppData\\Local',
    };
    const edge = join('C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe');
    const chrome = join('C:\\Users\\a\\AppData\\Local', 'Google', 'Chrome', 'Application', 'chrome.exe');
    expect(findBrowser(env, 'win32', (file) => file === edge)).toBe(edge);
    expect(findBrowser(env, 'win32', (file) => file === edge || file === chrome)).toBe(chrome);
  });

  test('on macOS: the applications', () => {
    const edge = '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge';
    expect(findBrowser({}, 'darwin', (file) => file === edge)).toBe(edge);
  });

  test('on Linux: the first of the usual names on the PATH', () => {
    const chromium = join('/usr/bin', 'chromium');
    expect(
      findBrowser(
        { PATH: ['/usr/local/bin', '/usr/bin'].join(process.platform === 'win32' ? ';' : ':') },
        'linux',
        (file) => file === chromium,
      ),
    ).toBe(chromium);
  });

  test('none: undefined, and the message says what to install or set', () => {
    for (const platform of ['win32', 'darwin', 'linux'] as const)
      expect(findBrowser({}, platform, none)).toBeUndefined();
    expect(NO_BROWSER).toContain('Chrome, Edge or Chromium');
    expect(NO_BROWSER).toContain(BROWSER_VARIABLE);
  });
});

describe('the file of the output folder a path is', () => {
  // Made when the tests run, and not when they are collected: a run that filters them out would leave it
  const dist = join(tmpdir(), `thane-prerender-test-${process.pid}-${Date.now()}`);
  beforeAll(() => {
    mkdirSync(join(dist, 'about'), { recursive: true });
    mkdirSync(join(dist, 'assets'), { recursive: true });
    writeFileSync(join(dist, 'index.html'), 'root');
    writeFileSync(join(dist, 'about', 'index.html'), 'about');
    writeFileSync(join(dist, 'assets', 'my logo.svg'), 'logo');
  });
  afterAll(() => rmSync(dist, { recursive: true, force: true }));

  test('a file by its path, and a route by its folder’s index.html', () => {
    expect(fileAt(dist, '/', '/index.html')).toBe(join(dist, 'index.html'));
    expect(fileAt(dist, '/', '/')).toBe(join(dist, 'index.html'));
    expect(fileAt(dist, '/', '/about')).toBe(join(dist, 'about', 'index.html'));
    expect(fileAt(dist, '/', '/about/')).toBe(join(dist, 'about', 'index.html'));
    expect(fileAt(dist, '/', '/assets/my%20logo.svg')).toBe(join(dist, 'assets', 'my logo.svg'));
  });

  test('a path with no file, a malformed one, and one that leaves the folder are none', () => {
    expect(fileAt(dist, '/', '/api/tip')).toBeUndefined();
    expect(fileAt(dist, '/', '/assets')).toBeUndefined();
    expect(fileAt(dist, '/', '/%E0%A4%A')).toBeUndefined();
    expect(fileAt(dist, '/', '/../' + dist.split(/[\\/]/).pop() + '/index.html')).toBe(join(dist, 'index.html'));
    expect(fileAt(join(dist, 'about'), '/', '/../index.html')).toBeUndefined();
    expect(fileAt(join(dist, 'about'), '/', '/%2e%2e/index.html')).toBeUndefined();
  });

  test('under a base path, the paths of the site start with it', () => {
    expect(fileAt(dist, '/docs/', '/docs/about')).toBe(join(dist, 'about', 'index.html'));
    expect(fileAt(dist, '/docs/', '/docs')).toBe(join(dist, 'index.html'));
    expect(fileAt(dist, '/docs/', '/about')).toBeUndefined();
    expect(fileAt(dist, '/docs/', '/docsabout')).toBeUndefined();
  });

  test('a build whose browser cannot be started fails, and names the browser', async () => {
    const before = process.env[BROWSER_VARIABLE];
    const missing = join(dist, 'no-such-browser');
    process.env[BROWSER_VARIABLE] = missing;
    try {
      const started = Date.now();
      await expect(
        prerender({ distDir: dist, base: '/', pages: [{ route: '/', file: 'index.html' }] }),
      ).rejects.toThrow(`--prerender could not start the browser at ${missing}.`);
      // At once, and not after the time a browser gets to start
      expect(Date.now() - started).toBeLessThan(10_000);
    } finally {
      if (before === undefined) delete process.env[BROWSER_VARIABLE];
      else process.env[BROWSER_VARIABLE] = before;
    }
  });
});

describe('a build with and without --prerender', () => {
  const ENTRY = `import { mount } from 'thane';
import { App } from './app';
mount(App);
`;
  const APP = `import { defineComponent, html, signal } from 'thane';
export const App = defineComponent(() => {
  const count = signal(0);
  return html\`<button class="add" @click=\${count(count() + 1)}>Count \${count()}</button>\`;
});
`;
  const build = async (prerendered: boolean): Promise<{ js: string; page: string }> => {
    const project = await createTempProject(ENTRY, { 'src/app.ts': APP });
    try {
      await runBuild(createTestBuildConfig(project, { isProd: true, sourcemap: false, prerender: prerendered }));
      return {
        js: await readBuiltJs(project.outDir),
        page: await readFile(join(project.outDir, 'index.html'), 'utf8'),
      };
    } finally {
      await removeTempProject(project);
    }
  };

  test('without it, the app holds nothing that takes a page over, and its page has no content', async () => {
    const { js, page } = await build(false);
    expect(js).not.toContain('thane-prerender');
    expect(page).not.toContain('thane-prerender');
    expect(page).not.toContain('class="add"');
  });

  // The build opens its pages in a browser of the machine: a machine without one fails the build (above)
  test.skipIf(!findBrowser())(
    'with it, the page holds what the app shows, and the app what takes it over',
    async () => {
      const { js, page } = await build(true);
      expect(js).toContain('thane-prerender');
      expect(page).toContain('<!--thane-prerender--><button class="add">Count <!---->0<!----></button>');
      expect(page).toContain('<style data-thane-prerender></style>');
      expect(page).toContain('<script type="module" src="/main-');
    },
  );
});

/**
 * An app of a few routes, built for production without --prerender (unless `build` says otherwise), so that a
 * test opens its pages with prerender() itself and reads the notes. `main` runs before the app mounts; each route
 * shows `<h1>` with its name. The system's temporary folder is one of the test's own while the test runs, so
 * that what the browser leaves there is seen.
 */
const withApp = async (
  main: string,
  routes: string[],
  test: (app: { dist: string; temp: string; pages: PrerenderPage[] }) => Promise<void>,
  build: Partial<BuildConfig> = {},
): Promise<void> => {
  const name = (route: string): string => route.replace(/[^a-z]/gi, '') || 'home';
  const component = (route: string): string => `Page${name(route).replace(/^./, (first) => first.toUpperCase())}`;
  const app = `import { defineComponent, html } from 'thane';
import { defineRoutes } from 'thane/router';
${[...routes, '/missing']
  .map(
    (route) =>
      `const ${component(route)} = defineComponent(() => ({ template: html\`<h1 class="page">${name(route)}</h1>\` }));`,
  )
  .join('\n')}
export const Routes = defineRoutes({
${routes.map((route) => `  '${route}': { component: ${component(route)} },`).join('\n')}
  notFound: { component: ${component('/missing')} },
});
export const Shell = defineComponent(() => ({ template: html\`<router-outlet></router-outlet>\` }));
`;
  const entry = `import { mount } from 'thane';
import { Routes, Shell } from './app';
${main}
mount(Shell, { routes: Routes });
`;
  const project = await createTempProject(entry, { 'src/app.ts': app });
  const temp = mkdtempSync(join(tmpdir(), 'thane-prerender-test-'));
  const saved = { TEMP: process.env['TEMP'], TMP: process.env['TMP'], TMPDIR: process.env['TMPDIR'] };
  try {
    for (const key of Object.keys(saved)) process.env[key] = temp;
    await runBuild(createTestBuildConfig(project, { isProd: true, sourcemap: false, ...build }));
    const pages = routes.map((route) => ({
      route,
      file: route === '/' ? 'index.html' : `${route.slice(1)}/index.html`,
    }));
    await test({ dist: project.outDir, temp, pages });
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(temp, { recursive: true, force: true });
    await removeTempProject(project);
  }
};

describe.skipIf(!findBrowser())('pages that stop the build’s browser', () => {
  test('a dialog is closed at once, and a page that never comes to rest is left as it was, and the rest written', async () => {
    const main = `if (location.pathname === '/alert') alert('Welcome');
if (location.pathname === '/loop') for (;;) Math.random();`;
    await withApp(main, ['/', '/alert', '/loop'], async ({ dist, temp, pages }) => {
      const plain = await readFile(join(dist, 'loop', 'index.html'), 'utf8');
      const { written, notes } = await prerender({ distDir: dist, base: '/', pages });
      expect(written.sort()).toEqual(['alert/index.html', 'index.html']);
      expect(await readFile(join(dist, 'alert', 'index.html'), 'utf8')).toContain('<h1 class="page">alert</h1>');
      expect(await readFile(join(dist, 'loop', 'index.html'), 'utf8')).toBe(plain);
      expect(notes).toContain('/alert: the page opened a dialog (alert "Welcome"), which the build closed');
      expect(notes.some((note) => note.startsWith('/loop: left as it was, as the page stopped answering'))).toBe(true);
      // The browser and its profile are gone with the build
      expect(readdirSync(temp)).toEqual([]);
    });
  }, 90_000);
});

describe.skipIf(!findBrowser())('200.html, the page without content', () => {
  test('is written also when the app leaves `/` and the root page stays as it was', async () => {
    const main = `if (location.pathname === '/') history.replaceState(null, '', '/start');`;
    await withApp(main, ['/', '/start'], async ({ dist, pages }) => {
      const plain = await readFile(join(dist, 'index.html'), 'utf8');
      const { written } = await prerender({ distDir: dist, base: '/', pages });
      expect(written).toEqual(['start/index.html']);
      expect(await readFile(join(dist, 'index.html'), 'utf8')).toBe(plain);
      expect(await readFile(join(dist, '200.html'), 'utf8')).toBe(plain);
      // That of an earlier build is replaced, and one the app has itself is not
      await writeFile(join(dist, '200.html'), 'an earlier build');
      await prerender({ distDir: dist, base: '/', pages, ownFallback: true });
      expect(await readFile(join(dist, '200.html'), 'utf8')).toBe('an earlier build');
      await prerender({ distDir: dist, base: '/', pages });
      expect(await readFile(join(dist, '200.html'), 'utf8')).toBe(plain);
    });
  }, 60_000);

  test('the pages keep their content when index.html is saved under `thane serve --prod --prerender`', async () => {
    const project = await createTempProject("document.querySelector('#app')!.innerHTML = '<h1>shown</h1>';");
    const plugin = PostBuildPlugin({
      ...createTestBuildConfig(project, { isProd: true, serve: true, prerender: true, port: 0 }),
      buildContext: { ...(await createBuildContext(project.root)), prerender: true },
    });
    const bundler = createBundler({ entryPoints: [project.entryPath], outdir: project.outDir, plugins: [plugin] });
    const page = (): Promise<string> => readFile(join(project.outDir, 'index.html'), 'utf8');
    try {
      await bundler.watch({ root: project.root, ignored: [project.outDir] });
      expect(await page()).toContain('<h1>shown</h1>');
      const source = await readFile(project.htmlPath, 'utf8');
      await writeFile(project.htmlPath, source.replace('<head>', '<head><title>edited</title>'));
      const edited = Date.now() + 20_000;
      while (!/edited[^]*<h1>shown/.test(await page()) && Date.now() < edited) await Bun.sleep(50);
      expect(await page()).toMatch(/edited[^]*<h1>shown/);
    } finally {
      await bundler.dispose();
      await removeTempProject(project);
    }
  }, 60_000);
});

describe.skipIf(!findBrowser())('a page that starts a worker', () => {
  test('comes to rest as any page does, and what the worker asks a server for gets no answer', async () => {
    const main = `new Worker('/worker.js').addEventListener('message', ({ data }) => (document.body.dataset.worker = data));`;
    await withApp(main, ['/'], async ({ dist, pages }) => {
      writeFileSync(join(dist, 'worker.js'), "postMessage('started'); fetch('/api/data');");
      const started = Date.now();
      const { written, notes } = await prerender({ distDir: dist, base: '/', pages });
      expect(Date.now() - started).toBeLessThan(10_000);
      expect(written).toEqual(['index.html']);
      expect(notes).toEqual(['/: written while it waits for /api/data (a build asks no server)']);
      expect(await readFile(join(dist, 'index.html'), 'utf8')).toContain(' data-worker="started"');
    });
  }, 60_000);
});

describe.skipIf(!findBrowser())('a page that asks another origin for data', () => {
  test('comes to rest though the request is held at its preflight, which is a request of its own', async () => {
    const main = `fetch('https://api.example.com/items', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: '{}',
}).catch(() => undefined);`;
    await withApp(main, ['/'], async ({ dist, pages }) => {
      const started = Date.now();
      const { written, notes } = await prerender({ distDir: dist, base: '/', pages });
      expect(Date.now() - started).toBeLessThan(10_000);
      expect(written).toEqual(['index.html']);
      expect(notes).toEqual(['/: written while it waits for https://api.example.com (a build asks no server)']);
    });
  }, 60_000);
});

describe.skipIf(!findBrowser())('each page the build opens', () => {
  test('is a first visit: it meets nothing another page stored', async () => {
    const main = `const visits = Number(localStorage.getItem('visits') ?? 0);
localStorage.setItem('visits', String(visits + 1));
document.cookie = 'seen=' + location.pathname;
document.body.dataset.visits = visits + ' ' + document.cookie;`;
    const routes = ['/', '/a', '/b', '/c', '/d', '/e'];
    await withApp(main, routes, async ({ dist, pages }) => {
      const { written } = await prerender({ distDir: dist, base: '/', pages });
      expect(written).toHaveLength(routes.length);
      for (const page of pages) {
        expect(await readFile(join(dist, page.file), 'utf8')).toContain(`<body data-visits="0 seen=${page.route}"`);
      }
    });
  }, 60_000);
});

describe.skipIf(!findBrowser())('a route whose path is not ASCII', () => {
  test('is written into the page the build wrote for it', async () => {
    await withApp(
      '',
      ['/', '/über'],
      async ({ dist }) => {
        expect(readdirSync(dist)).not.toContain('%C3%BCber');
        const page = await readFile(join(dist, 'über', 'index.html'), 'utf8');
        expect(page).toContain('<!--thane-prerender-->');
        expect(page).toContain(pageScript('/über'));
      },
      { prerender: true },
    );
  }, 60_000);
});

describe.skipIf(!findBrowser())('the route the app showed', () => {
  test('is read from the page: its notFound page stays, a page still waiting is written if the app shows a shell', async () => {
    // The router marks the route on <html>; here each page marks it itself once it has loaded, after the router
    const main = `const marks: Record<string, string> = { '/gone': 'notFound', '/wait': '', '/blank': '' };
if (location.pathname === '/blank') document.head.append(Object.assign(document.createElement('style'), { textContent: 'router-outlet{display:none}' }));
addEventListener('load', () => setTimeout(() => {
  const mark = marks[location.pathname];
  if (mark !== undefined) document.documentElement.setAttribute('data-thane-route', mark);
}));`;
    const warned = spyOn(logger, 'warn').mockImplementation(() => undefined);
    try {
      await withApp(
        main,
        ['/', '/gone', '/wait', '/blank'],
        async ({ dist }) => {
          const notes = warned.mock.calls.map(([, message]) => String(message).replace(/^Prerender: /, ''));
          expect(notes.sort()).toEqual([
            '/blank: left as it was, as no page was mounted on the route when the build read it (a guard or a lazy page still waiting), and the app showed nothing',
            '/gone: left as it was, as the app showed its notFound page there',
            '/wait: written with what the app showed around the route, as no page was mounted on the route when the build read it (a guard or a lazy page still waiting)',
          ]);
          expect(await readFile(join(dist, 'index.html'), 'utf8')).toContain('<h1 class="page">home</h1>');
          expect(await readFile(join(dist, 'wait', 'index.html'), 'utf8')).toContain('<h1 class="page">wait</h1>');
          expect(await readFile(join(dist, 'gone', 'index.html'), 'utf8')).not.toContain('thane-prerender');
          expect(await readFile(join(dist, 'blank', 'index.html'), 'utf8')).not.toContain('thane-prerender');
        },
        { prerender: true },
      );
    } finally {
      warned.mockRestore();
    }
  }, 60_000);
});

describe.skipIf(!findBrowser())('a page that fails the build', () => {
  test('ends it at once: the reads of the other pages stop, and nothing is left running', async () => {
    // A page that cannot be read, and one that never comes to rest, as it asks for data again and again
    const main = `if (location.pathname === '/broken') addEventListener('load', () => document.body.remove());
if (location.pathname === '/busy') setInterval(() => void fetch('/ping?' + Math.random()).catch(() => undefined), 50);`;
    await withApp(main, ['/', '/broken', '/busy'], async ({ dist, temp, pages }) => {
      // In a process of its own, which ends when nothing of the build is left running
      const script = join(dist, '..', 'run.ts');
      writeFileSync(
        script,
        `import { prerender } from ${JSON.stringify(join(import.meta.dir, 'prerender.ts'))};
await prerender(${JSON.stringify({ distDir: dist, base: '/', pages })}).then(
  () => console.log('written'),
  (error) => console.log(error.message),
);`,
      );
      const started = Date.now();
      const run = Bun.spawn([process.execPath, script], { stdout: 'pipe', stderr: 'ignore', env: process.env });
      const output = await new Response(run.stdout).text();
      await run.exited;
      expect(output).toStartWith('--prerender could not read /broken: ');
      expect(Date.now() - started).toBeLessThan(10_000);
      expect(readdirSync(temp)).toEqual([]);
    });
  }, 60_000);
});

describe.skipIf(!findBrowser())('a page that opens a WebSocket', () => {
  test('is written while its socket connects, and the socket reaches no server', async () => {
    const connected: string[] = [];
    const server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch: (request, server) => (server.upgrade(request) ? undefined : new Response('no socket', { status: 400 })),
      websocket: {
        open: (socket) => void connected.push(socket.remoteAddress),
        message: () => undefined,
      },
    });
    try {
      const main = `const socket = new WebSocket('ws://127.0.0.1:${server.port}/live');
socket.addEventListener('open', () => (document.body.dataset.socket = 'open'));
document.body.dataset.socket = String(socket.readyState) + (socket.readyState === WebSocket.CONNECTING ? ' connecting' : '');`;
      await withApp(main, ['/'], async ({ dist, pages }) => {
        const { written } = await prerender({ distDir: dist, base: '/', pages });
        expect(written).toEqual(['index.html']);
        const page = await readFile(join(dist, 'index.html'), 'utf8');
        expect(page).toContain('<body data-socket="0 connecting"');
        expect(page).toContain('<h1 class="page">home</h1>');
      });
      expect(connected).toEqual([]);
    } finally {
      server.stop(true);
    }
  }, 60_000);

  test('a worker’s socket reaches no server either', async () => {
    const connected: string[] = [];
    const server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch: (request, server) => (server.upgrade(request) ? undefined : new Response('no socket', { status: 400 })),
      websocket: {
        open: (socket) => void connected.push(socket.remoteAddress),
        message: () => undefined,
      },
    });
    try {
      const main = `new Worker('/worker.js').addEventListener('message', ({ data }) => (document.body.dataset.socket = data));`;
      await withApp(main, ['/'], async ({ dist, pages }) => {
        writeFileSync(
          join(dist, 'worker.js'),
          `const socket = new WebSocket('ws://127.0.0.1:${server.port}/live');
socket.addEventListener('open', () => postMessage('open'));
postMessage(String(socket.readyState));`,
        );
        const { written } = await prerender({ distDir: dist, base: '/', pages });
        expect(written).toEqual(['index.html']);
        expect(await readFile(join(dist, 'index.html'), 'utf8')).toContain(' data-socket="0"');
      });
      expect(connected).toEqual([]);
    } finally {
      server.stop(true);
    }
  }, 60_000);
});

describe.skipIf(!findBrowser())('a page that starts a service worker or a shared worker', () => {
  test('is written at once, and neither reaches a server', async () => {
    const asked: string[] = [];
    const server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch: (request) => {
        asked.push(new URL(request.url).pathname);
        return new Response('{}', { headers: { 'access-control-allow-origin': '*' } });
      },
    });
    try {
      const main = `navigator.serviceWorker.register('/sw.js').then(() => (document.body.dataset.sw = 'registered'));
const shared = new SharedWorker('/shared.js');
shared.port.onmessage = ({ data }) => (document.body.dataset.shared = data);`;
      await withApp(main, ['/'], async ({ dist, pages }) => {
        const api = `http://127.0.0.1:${server.port}`;
        writeFileSync(
          join(dist, 'sw.js'),
          `self.addEventListener('install', () => fetch('${api}/from-service-worker'));`,
        );
        writeFileSync(
          join(dist, 'shared.js'),
          `fetch('${api}/from-shared-worker'); onconnect = ({ ports }) => ports[0].postMessage('hi');`,
        );
        const started = Date.now();
        const { written, notes } = await prerender({ distDir: dist, base: '/', pages });
        expect(Date.now() - started).toBeLessThan(10_000);
        expect(written).toEqual(['index.html']);
        expect(notes).toEqual([]);
        const page = await readFile(join(dist, 'index.html'), 'utf8');
        expect(page).toContain('<h1 class="page">home</h1>');
        expect(page).not.toContain('data-sw');
        expect(page).not.toContain('data-shared');
      });
      expect(asked).toEqual([]);
    } finally {
      server.stop(true);
    }
  }, 60_000);
});
