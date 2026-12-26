/**
 * Characterisation of dev-server request routing and compression.
 *
 * Real `DevServer` instances on port 0 serve a temporary dist directory. Each request pins the
 * status, the headers the server sets, and the body (decoded, for compressed responses: a change to the
 * compression may change the compressed bytes but not what they decode to).
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { DevServer, type DevServerOptions } from './dev-server.js';

const INDEX = '<!doctype html><p>index</p>';
const MAIN_JS = 'console.log(1);'.repeat(50);

let root = '';
let dist = '';
let distWithoutIndex = '';

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'thane-dev-server-'));
  dist = join(root, 'dist');
  mkdirSync(join(dist, 'assets'), { recursive: true });
  mkdirSync(join(dist, 'dir.d'), { recursive: true });
  writeFileSync(join(dist, 'index.html'), INDEX);
  writeFileSync(join(dist, 'main.js'), MAIN_JS);
  writeFileSync(join(dist, 'main-k3jd92ls.js'), MAIN_JS);
  // An asset whose name looks like one with a hash, and has none
  writeFileSync(join(dist, 'assets', 'team-building.js'), MAIN_JS);
  writeFileSync(join(dist, 'assets', 'My Logo.png'), 'PNGDATA');
  writeFileSync(join(dist, 'café.txt'), 'cafe');
  writeFileSync(join(root, 'secret.txt'), 'secret');
  distWithoutIndex = join(root, 'dist-without-index');
  mkdirSync(distWithoutIndex);
  writeFileSync(join(distWithoutIndex, 'main.js'), MAIN_JS);
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

interface Served {
  status: number;
  /** The headers the server sets itself */
  headers: Record<string, string>;
  /** The body, decoded according to Content-Encoding */
  body: string;
}

const OWN_HEADERS = ['cache-control', 'content-encoding', 'content-type', 'vary'];

/** Start a server for the duration of `fn`, with its console output silenced. */
const withServer = async (
  options: Partial<DevServerOptions>,
  fn: (get: (path: string, acceptEncoding?: string, accept?: string) => Promise<Served>) => Promise<void>,
) => {
  const info = console.info;
  console.info = () => {};
  const server = new DevServer({ distDir: dist, host: 'localhost', port: 0, ...options });
  // What a build tells the server of its output
  server.namedByContent(['main-k3jd92ls.js']);
  try {
    server.start(0);
  } finally {
    console.info = info;
  }
  const base = (server as unknown as { server: { url: URL } }).server.url.href.replace(/\/$/, '');
  const get = async (path: string, acceptEncoding = 'identity', accept = '*/*'): Promise<Served> => {
    const res = await fetch(base + path, {
      headers: { accept, 'accept-encoding': acceptEncoding },
      decompress: false,
    } as RequestInit);
    const raw = new Uint8Array(await res.arrayBuffer());
    const encoding = res.headers.get('content-encoding');
    const decoded = encoding === 'br' ? brotliDecompressSync(raw) : encoding === 'gzip' ? gunzipSync(raw) : raw;
    const headers: Record<string, string> = {};
    for (const name of OWN_HEADERS) {
      const value = res.headers.get(name);
      if (value !== null && (res.status === 200 || name !== 'content-type')) headers[name] = value;
    }
    return { status: res.status, headers, body: new TextDecoder().decode(decoded) };
  };
  try {
    await fn(get);
  } finally {
    server.stop();
  }
};

/**
 * A production server lets a file be cached for a year when its name carries the hash of its content (`hashed`);
 * every other file, and every file of a development server, is revalidated
 */
const file = (
  isProd: boolean,
  contentType: string,
  body: string,
  extra: Record<string, string> = {},
  hashed = false,
): Served => ({
  status: 200,
  headers: {
    'cache-control': isProd && hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
    'content-type': contentType,
    ...extra,
  },
  body,
});
const index = (extra: Record<string, string> = {}): Served => ({
  status: 200,
  headers: { 'cache-control': 'no-cache', 'content-type': 'text/html; charset=utf-8', ...extra },
  body: INDEX,
});
const status = (code: number, body: string): Served => ({ status: code, headers: {}, body });

/** Routes whose outcome does not depend on the server options, apart from compression headers. */
const routes = (isProd: boolean, vary: Record<string, string>): Array<[string, Served]> => [
  ['/', index(vary)],
  ['/main.js', file(isProd, 'text/javascript; charset=utf-8', MAIN_JS, vary)],
  ['/main.js?v=1', file(isProd, 'text/javascript; charset=utf-8', MAIN_JS, vary)],
  ['/main-k3jd92ls.js', file(isProd, 'text/javascript; charset=utf-8', MAIN_JS, vary, true)],
  ['/assets/team-building.js', file(isProd, 'text/javascript; charset=utf-8', MAIN_JS, vary)],
  // A directory without an extension falls back to index.html; with one it is a 404 to what does not ask for a page
  ['/assets', index(vary)],
  ['/assets/', index(vary)],
  ['/dir.d', status(404, 'Not Found')],
  // Extension-less paths are client routes
  ['/about', index(vary)],
  ['/nested/route/x', index(vary)],
  ['/v1.2/users', index(vary)],
  ['/missing.js', status(404, 'Not Found')],
  ['/missing.css', status(404, 'Not Found')],
  // Percent-encoded names are decoded before the lookup
  ['/assets/My%20Logo.png', file(isProd, 'image/png', 'PNGDATA')],
  ['/caf%C3%A9.txt', file(isProd, 'text/plain; charset=utf-8', 'cafe', vary)],
  // Traversal and malformed escapes are refused
  ['/..%2F..%2Fsecret.txt', status(403, 'Forbidden')],
  ['/..%2Fsecret.txt', status(403, 'Forbidden')],
  ['/assets/%E0%A4%A', status(403, 'Forbidden')],
  // No file has a NUL in its name
  ['/main.js%00', status(403, 'Forbidden')],
  ['/%00', status(403, 'Forbidden')],
  // A name the file system refuses is a file that is not there
  ['/a%3Cb%3E%7C%3F%2A.js', status(404, 'Not Found')],
  [`/${'x'.repeat(5000)}.js`, status(404, 'Not Found')],
];

describe('dev server routing without compression', () => {
  test('development server', async () => {
    await withServer({ isProd: false, useGzip: false }, async (get) => {
      for (const [path, expected] of routes(false, {})) {
        expect([path, await get(path)]).toEqual([path, expected]);
      }
      // The browser-event socket path refuses a plain request in development: it names no origin
      expect(await get('/__thane-browser-events')).toEqual(status(403, 'Forbidden'));
      // Compression is off: accept-encoding is ignored
      expect(await get('/main.js', 'br, gzip')).toEqual(file(false, 'text/javascript; charset=utf-8', MAIN_JS));
    });
  });

  test('production server: the socket path is an ordinary client route', async () => {
    await withServer({ isProd: true, useGzip: false }, async (get) => {
      for (const [path, expected] of routes(true, {})) {
        expect([path, await get(path)]).toEqual([path, expected]);
      }
      expect(await get('/__thane-browser-events')).toEqual(index());
    });
  });
});

test('an address whose last part has a dot is a page where a page is opened, and a missing file where one is asked for', async () => {
  // What a browser sends for a page, for an image, and for a script or a fetch
  const opened = 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8';
  for (const isProd of [true, false]) {
    await withServer({ isProd, useGzip: false }, async (get) => {
      for (const path of ['/users/jane.doe', '/pokemon/mr.mime', '/dir.d', '/report.pdf']) {
        expect([path, await get(path, 'identity', opened)]).toEqual([path, index()]);
        for (const accept of ['image/avif,image/webp,image/png,image/svg+xml,*/*;q=0.8', '*/*']) {
          expect([path, await get(path, 'identity', accept)]).toEqual([path, status(404, 'Not Found')]);
        }
      }
      // A file that is there is that file, opened or asked for
      expect((await get('/caf%C3%A9.txt', 'identity', opened)).body).toBe('cafe');
    });
  }
});

describe('the host a request names', () => {
  const REFUSAL = 'Forbidden: this server answers to localhost, to an IP address and to the name --host gives it.';
  /** The status and the body of `/main.js` asked of a server on `serverHost`, under the `Host` header `host` */
  const asked = async (
    serverHost: string,
    hosts: string[],
    isProd = false,
  ): Promise<Array<[string, number, string]>> => {
    const info = console.info;
    console.info = () => {};
    const server = new DevServer({ distDir: dist, host: serverHost, port: 0, isProd });
    try {
      server.start(0);
    } finally {
      console.info = info;
    }
    const { port } = (server as unknown as { server: { port: number } }).server;
    try {
      const answers: Array<[string, number, string]> = [];
      for (const host of hosts) {
        const response = await fetch(
          `http://${serverHost === 'localhost' ? serverHost : '127.0.0.1'}:${port}/main.js`,
          {
            headers: { Host: host.replace('PORT', String(port)) },
          },
        );
        answers.push([host, response.status, response.status === 200 ? 'the file' : await response.text()]);
      }
      return answers;
    } finally {
      server.stop();
    }
  };

  test('localhost, a name under it and an IP address are answered, with or without a port', async () => {
    const hosts = ['localhost', 'localhost:PORT', 'LOCALHOST:PORT', 'app.localhost:PORT', '127.0.0.1:PORT'];
    hosts.push('192.168.1.20:PORT', '[::1]:PORT', '[fe80::1]');
    expect(await asked('127.0.0.1', hosts)).toEqual(hosts.map((host) => [host, 200, 'the file']));
  });

  test('another name is refused, in development and in production, and so is a request with no name', async () => {
    const hosts = ['attacker.example', 'attacker.example:PORT', 'localhost.attacker.example:PORT'];
    hosts.push('127.0.0.1.attacker.example', 'localhost@attacker.example', 'not a host', '');
    for (const isProd of [false, true]) {
      expect(await asked('127.0.0.1', hosts, isProd)).toEqual(hosts.map((host) => [host, 403, REFUSAL]));
    }
  });

  test('the name --host gives is answered, and no other', async () => {
    expect(await asked('localhost', ['localhost:PORT', 'my-machine.test:PORT'])).toEqual([
      ['localhost:PORT', 200, 'the file'],
      ['my-machine.test:PORT', 403, REFUSAL],
    ]);
    const server = new DevServer({ distDir: dist, host: 'My-Machine.test' });
    const names = (server as unknown as { hostNames: Set<string> }).hostNames;
    expect([...names]).toEqual(['my-machine.test']);
  });

  test('a server on every interface is answered under the name of the machine', async () => {
    const machine = hostname().toLowerCase();
    expect(await asked('0.0.0.0', [`${machine}:PORT`, `${machine}.local:PORT`, 'attacker.example:PORT'])).toEqual([
      [`${machine}:PORT`, 200, 'the file'],
      [`${machine}.local:PORT`, 200, 'the file'],
      ['attacker.example:PORT', 403, REFUSAL],
    ]);
  });
});

describe('what a response says of its file', () => {
  const headersOf = async (isProd: boolean, path: string): Promise<Array<string | null>> => {
    let headers: Array<string | null> = [];
    const info = console.info;
    console.info = () => {};
    const server = new DevServer({ distDir: dist, host: 'localhost', port: 0, isProd });
    try {
      server.start(0);
    } finally {
      console.info = info;
    }
    try {
      const response = await fetch((server as unknown as { server: { url: URL } }).server.url.href + path);
      headers = [response.headers.get('x-content-type-options'), response.headers.get('cross-origin-resource-policy')];
    } finally {
      server.stop();
    }
    return headers;
  };

  test('development: no sniffing of its type, and only a page of the server itself loads it', async () => {
    expect(await headersOf(false, 'main.js')).toEqual(['nosniff', 'same-origin']);
    expect(await headersOf(false, 'about')).toEqual(['nosniff', 'same-origin']);
  });

  test('production: no sniffing of its type', async () => {
    expect(await headersOf(true, 'main.js')).toEqual(['nosniff', null]);
    expect(await headersOf(true, 'about')).toEqual(['nosniff', null]);
  });
});

describe('a dist without index.html', () => {
  for (const isProd of [false, true]) {
    for (const useGzip of [false, true]) {
      test(`${isProd ? 'production' : 'development'}${useGzip ? ', useGzip' : ''}: client routes get a 404`, async () => {
        await withServer({ distDir: distWithoutIndex, isProd, useGzip }, async (get) => {
          expect(await get('/')).toEqual(status(404, 'Not Found'));
          expect(await get('/about', 'br, gzip')).toEqual(status(404, 'Not Found'));
          expect(await get('/missing.js')).toEqual(status(404, 'Not Found'));
          expect((await get('/main.js')).status).toBe(200);
        });
      });
    }
  }
});

describe('dev server routing with useGzip', () => {
  for (const isProd of [false, true]) {
    test(`${isProd ? 'production' : 'development'}: routes, Vary on compressible responses`, async () => {
      await withServer({ isProd, useGzip: true }, async (get) => {
        for (const [path, expected] of routes(isProd, { vary: 'Accept-Encoding' })) {
          expect([path, await get(path)]).toEqual([path, expected]);
        }
      });
    });

    test(`${isProd ? 'production' : 'development'}: brotli is preferred, gzip next, identity otherwise`, async () => {
      await withServer({ isProd, useGzip: true }, async (get) => {
        const vary = { vary: 'Accept-Encoding' };
        expect(await get('/main.js', 'br')).toEqual(
          file(isProd, 'text/javascript; charset=utf-8', MAIN_JS, { ...vary, 'content-encoding': 'br' }),
        );
        expect(await get('/main.js', 'gzip')).toEqual(
          file(isProd, 'text/javascript; charset=utf-8', MAIN_JS, { ...vary, 'content-encoding': 'gzip' }),
        );
        expect(await get('/main.js', 'gzip, deflate, br')).toEqual(
          file(isProd, 'text/javascript; charset=utf-8', MAIN_JS, { ...vary, 'content-encoding': 'br' }),
        );
        expect(await get('/main.js', 'deflate')).toEqual(file(isProd, 'text/javascript; charset=utf-8', MAIN_JS, vary));
        // The index.html fallback is compressed too
        expect(await get('/about', 'gzip')).toEqual(index({ ...vary, 'content-encoding': 'gzip' }));
        // Images are never compressed and carry no Vary
        expect(await get('/assets/My%20Logo.png', 'br')).toEqual(file(isProd, 'image/png', 'PNGDATA'));
      });
    });
  }
});

describe('page reloads', () => {
  /**
   * A started server, and a socket connected to it as the server's own page connects: from the server's origin,
   * naming the build the page loaded from. `from` gives another origin (null: none), `build` another build.
   */
  const withSocket = async (
    fn: (server: DevServer, messages: string[], socket: WebSocket) => Promise<void>,
    from?: string | null,
    build?: string,
  ) => {
    const info = console.info;
    console.info = () => {};
    const server = new DevServer({ distDir: dist, host: 'localhost', port: 0, isProd: false });
    try {
      server.start(0);
    } finally {
      console.info = info;
    }
    const url = (server as unknown as { server: { url: URL } }).server.url;
    const origin = from === undefined ? url.origin : from;
    const named = build ?? server.currentBuild;
    const socket = new WebSocket(
      `ws://${url.host}/__thane-browser-events?build=${named}&at=${named}`,
      (origin === null ? {} : { headers: { Origin: origin } }) as never,
    );
    const messages: string[] = [];
    socket.addEventListener('message', (event) => messages.push(String(event.data)));
    try {
      await new Promise((resolve, reject) => {
        socket.addEventListener('open', resolve);
        socket.addEventListener('error', reject);
      });
      await fn(server, messages, socket);
    } finally {
      socket.close();
      server.stop();
    }
  };

  /** What the server prints while `fn` runs */
  const printed = async (fn: () => Promise<void>): Promise<string[]> => {
    const lines: string[] = [];
    const error = console.error;
    console.error = (...args: unknown[]) => lines.push(args.join(' '));
    try {
      await fn();
    } finally {
      console.error = error;
    }
    return lines;
  };
  const pageError = JSON.stringify({ level: 'pageerror', message: 'boom' });

  test('a socket from another origin, or from none, is refused', async () => {
    for (const from of ['http://attacker.example', 'http://localhost:1', 'null', 'not an origin', null]) {
      let opened = false;
      await withSocket(async () => {
        opened = true;
      }, from).catch(() => {});
      expect([from, opened]).toEqual([from, false]);
    }
  });

  test('a socket that names another build than the page has is sent no update, and nothing it sends is printed', async () => {
    for (const build of ['', 'guess.1', '.0']) {
      await withSocket(
        async (server, messages, socket) => {
          await waitFor(() => messages.length > 0);
          expect(messages).toEqual(['reload']);
          const lines = await printed(async () => {
            socket.send(pageError);
            server.hotUpdate([{ key: 'src/card.ts', code: 'module.exports = 1;', needs: {}, lazy: [] }]);
            server.reloadPages();
            await Bun.sleep(60);
          });
          expect(lines).toEqual([]);
          expect(messages).toEqual(['reload']);
        },
        undefined,
        build,
      );
    }
  });

  test('the page of the server has its errors printed', async () => {
    await withSocket(async (_server, _messages, socket) => {
      let lines: string[] = [];
      lines = await printed(async () => {
        socket.send(pageError);
        socket.send('not a message');
        socket.send(JSON.stringify({ level: 'made-up', message: 'x' }));
        for (let i = 0; i < 100 && lines.length < 2; i++) await Bun.sleep(10);
        await Bun.sleep(30);
      });
      expect(lines).toEqual(['[THANE_BROWSER_ERROR] Uncaught boom', '']);
    });
  });

  test('the name of a build cannot be guessed: it starts with random characters, other in every run', () => {
    const builds = [0, 1].map(() => new DevServer({ distDir: dist }).currentBuild);
    expect(builds[0]).toMatch(/^[\w-]{22}\.0$/);
    expect(builds[1]).toMatch(/^[\w-]{22}\.0$/);
    expect(builds[0]).not.toBe(builds[1]);
  });

  const waitFor = async (condition: () => boolean): Promise<void> => {
    for (let i = 0; i < 100 && !condition(); i++) await Bun.sleep(10);
  };

  test('development: every open page is told to reload', async () => {
    await withSocket(async (server, messages) => {
      server.reloadPages();
      await waitFor(() => messages.length > 0);
      expect(messages).toEqual(['reload']);
    });
  });

  test('development: a hot update goes to every open page', async () => {
    await withSocket(async (server, messages) => {
      const update = { key: 'src/card.ts', code: 'module.exports = 1;', needs: { thane: ['signal'] }, lazy: [] };
      server.hotUpdate([update]);
      await waitFor(() => messages.length > 0);
      // With the build it brings the page to
      expect(messages.map((message) => JSON.parse(message))).toEqual([{ hot: [update], build: server.currentBuild }]);
    });
  });

  test('the page script reloads when told to, and when a hot update does not apply', () => {
    const html = DevServer.injectBrowserRelayScript('<head></head>');
    expect(html).toContain("if (event.data === 'reload') return location.reload();");
    expect(html).toContain('if (applyHotUpdates(message.hot)) at = message.build;\n      else location.reload();');
    // Components register for swapping before the app's module runs
    expect(html).toContain('const hot = (window.__thaneHot = {});');
    expect(html).toContain("id.startsWith('__thane_package__:')");
  });

  /**
   * The page script, run with a fake socket and page: `modules` is what the page's modules registered. Returns
   * a function that sends a hot update, how often the page reloaded, and the page's hot state.
   */
  const page = (modules: Map<string, unknown>) => {
    const script = /<script>([\s\S]*)<\/script>/.exec(DevServer.injectBrowserRelayScript(''))![1]!;
    const listeners = new Map<string, (event: { data: string }) => void>();
    class FakeSocket {
      static OPEN = 1;
      readyState = 0;
      addEventListener(type: string, listener: (event: { data: string }) => void) {
        listeners.set(type, listener);
      }
      send() {}
    }
    const reloads = { count: 0 };
    const location = { protocol: 'http:', host: 'x', href: 'http://x/', reload: () => reloads.count++ };
    const window: {
      __thaneModules: Map<string, unknown>;
      __thaneHot?: {
        running?: string;
        ran?: (module: string) => void;
        loaded?: (module: string) => void;
        import?: (module: string) => Promise<unknown>;
      };
      addEventListener(): void;
    } = { __thaneModules: modules, addEventListener() {} };
    const console = { error() {} };
    new Function('window', 'WebSocket', 'location', 'console', 'setTimeout', script)(
      window,
      FakeSocket,
      location,
      console,
      () => {},
    );
    const sendAll = (updates: object[]) => listeners.get('message')!({ data: JSON.stringify({ hot: updates }) });
    const send = (update: object) => sendAll([update]);
    return { send, sendAll, reloads, hot: window.__thaneHot! };
  };
  const CODE = 'module.exports = { made: require("__thane_package__:thane").signal(2) };';

  test('the page runs an update whose package bindings its modules registered, and keeps its new exports', () => {
    const modules = new Map<string, unknown>([
      ['src/card.ts', {}],
      ['pkg:thane', { signal: (n: number) => n * 2 }],
    ]);
    const { send, reloads } = page(modules);
    send({ key: 'src/card.ts', code: CODE, needs: { thane: ['signal'] } });
    expect(reloads.count).toBe(0);
    expect(modules.get('src/card.ts')).toEqual({ made: 4 });
  });

  test('the page reloads for an update that reads a binding no module registered', () => {
    const modules = new Map<string, unknown>([
      ['src/card.ts', {}],
      ['pkg:thane', { signal: () => 0 }],
    ]);
    const { send, reloads } = page(modules);
    send({ key: 'src/card.ts', code: CODE, needs: { thane: ['signal', 'effect'] } });
    send({ key: 'src/card.ts', code: CODE, needs: { 'thane/router': ['navigate'] } });
    // A whole namespace is there when a module registered it whole
    send({ key: 'src/card.ts', code: CODE, needs: { thane: ['*'] } });
    expect(reloads.count).toBe(3);
    modules.set('pkg*:thane', true);
    send({ key: 'src/card.ts', code: CODE, needs: { thane: ['*'] } });
    expect(reloads.count).toBe(3);
  });

  test('the update of a module the page has not loaded waits for it, and runs when it has loaded', () => {
    const modules = new Map<string, unknown>([
      ['src/store.ts', { step: 1 }],
      ['pkg:thane', { signal: (n: number) => n * 2 }],
    ]);
    const { sendAll, reloads, hot } = page(modules);
    const PAGE = 'module.exports = { step: require("__thane_module__:src/store.ts").step };';
    sendAll([
      { key: 'src/store.ts', code: 'module.exports = { step: 5 };', needs: {} },
      { key: 'src/page.ts', code: PAGE, needs: {} },
    ]);
    // The store ran again; the page's module is not there to run
    expect(reloads.count).toBe(0);
    expect(modules.get('src/store.ts')).toEqual({ step: 5 });
    expect(modules.has('src/page.ts')).toBe(false);
    // A later update of the same module takes the first one's place
    sendAll([{ key: 'src/store.ts', code: 'module.exports = { step: 7 };', needs: {} }]);
    sendAll([{ key: 'src/page.ts', code: PAGE.replace('step:', 'now:'), needs: {} }]);
    // The page loads the module, as the build bundled it at first: it registers, tells the page, and its update
    // runs with the store as it is now
    modules.set('src/page.ts', { step: 1 });
    hot.loaded!('src/page.ts');
    expect(modules.get('src/page.ts')).toEqual({ now: 7 });
    expect(reloads.count).toBe(0);
    // Once: a module that tells the page again has no update waiting
    modules.set('src/page.ts', { step: 1 });
    hot.loaded!('src/page.ts');
    expect(modules.get('src/page.ts')).toEqual({ step: 1 });
  });

  test('a waiting update that the page cannot run reloads it when its module loads', () => {
    for (const update of [
      { key: 'src/page.ts', code: CODE, needs: { thane: ['effect'] } },
      { key: 'src/page.ts', code: 'require("__thane_module__:src/new.ts");', needs: {} },
    ]) {
      const modules = new Map<string, unknown>([['pkg:thane', { signal: () => 0 }]]);
      const { sendAll, reloads, hot } = page(modules);
      sendAll([update]);
      expect(reloads.count).toBe(0);
      modules.set('src/page.ts', {});
      hot.loaded!('src/page.ts');
      expect(reloads.count).toBe(1);
    }
  });

  test('a module that ran again imports lazily from the page: the module it has, or the import it holds', async () => {
    const lazy = { name: 'as first loaded' };
    const modules = new Map<string, unknown>([['src/shell.ts', {}]]);
    const { sendAll, reloads, hot } = page(modules);
    // The page can neither give nor load the module: it reloads
    sendAll([{ key: 'src/shell.ts', code: '', needs: {}, lazy: ['src/dialog.ts'] }]);
    expect(reloads.count).toBe(1);
    await expect(hot.import!('src/dialog.ts')).rejects.toThrow('not loaded in the page: src/dialog.ts');
    // It holds the import the module registered when it loaded: the update runs, and the import loads it
    let loads = 0;
    modules.set('lazy:src/dialog.ts', async () => {
      loads++;
      modules.set('src/dialog.ts', lazy);
      return lazy;
    });
    sendAll([
      { key: 'src/dialog.ts', code: 'module.exports = { name: "updated" };', needs: {} },
      { key: 'src/shell.ts', code: '', needs: {}, lazy: ['src/dialog.ts'] },
    ]);
    expect(reloads.count).toBe(1);
    expect(await hot.import!('src/dialog.ts')).toBe(lazy);
    // Loaded: the page gives the module as it has it now, and does not load it again
    modules.set('src/dialog.ts', { name: 'updated' });
    expect(await hot.import!('src/dialog.ts')).toEqual({ name: 'updated' });
    expect(loads).toBe(1);
  });

  test('the page tells the runtime which module runs, while it runs, and that it has run', () => {
    const seen: unknown[] = [];
    const modules = new Map<string, unknown>([['src/theme.ts', {}]]);
    const { send, reloads, hot } = page(modules);
    modules.set('pkg:probe', { note: () => seen.push(hot.running) });
    hot.ran = (module) => seen.push(`ran ${module}, running ${hot.running}`);
    send({ key: 'src/theme.ts', code: 'require("__thane_package__:probe").note();', needs: { probe: ['note'] } });
    expect(seen).toEqual(['src/theme.ts', 'ran src/theme.ts, running undefined']);
    expect(reloads.count).toBe(0);
  });

  test('a module that throws has not run, and the page reloads', () => {
    const seen: string[] = [];
    const { send, reloads, hot } = page(new Map<string, unknown>([['src/theme.ts', {}]]));
    hot.ran = (module) => seen.push(module);
    send({ key: 'src/theme.ts', code: 'throw new Error("no");', needs: {} });
    expect(seen).toEqual([]);
    expect(hot.running).toBeUndefined();
    expect(reloads.count).toBe(1);
  });
});

describe('development: the files of earlier builds, for the pages still open on them', () => {
  let out = '';
  let keptDir = '';
  let server: DevServer;
  let base = '';
  const sockets: WebSocket[] = [];
  const text = async (path: string): Promise<string> => {
    const response = await fetch(base + path);
    return response.status === 200 ? response.text() : String(response.status);
  };
  /** A build: the bundler writes its files, and removes the ones of the build before that it did not write again */
  const build = (files: Record<string, string>): string => {
    for (const name of readdirSync(out)) rmSync(join(out, name));
    for (const [name, content] of Object.entries(files)) writeFileSync(join(out, name), content);
    server.built(Object.keys(files));
    return server.currentBuild;
  };
  /** A page that loaded from `from` and ran its last update at `at` connects: its socket, and what it is told */
  const page = async (from: string, at = from): Promise<{ socket: WebSocket; messages: string[] }> => {
    const socket = new WebSocket(`${base.replace('http', 'ws')}/__thane-browser-events?build=${from}&at=${at}`, {
      headers: { Origin: base },
    } as never);
    sockets.push(socket);
    const messages: string[] = [];
    socket.addEventListener('message', (event) => messages.push(String(event.data)));
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve);
      socket.addEventListener('error', reject);
    });
    await Bun.sleep(30);
    return { socket, messages };
  };
  const closed = async (socket: WebSocket): Promise<void> => {
    socket.close();
    await Bun.sleep(50);
  };

  beforeAll(() => {
    out = join(root, 'dev-out');
    keptDir = join(root, 'dev-kept');
    mkdirSync(out);
    // A folder left by a server that was stopped without a word is emptied by the first build
    mkdirSync(keptDir);
    writeFileSync(join(keptDir, 'left-over.js'), 'old');
    const info = console.info;
    console.info = () => {};
    server = new DevServer({ distDir: out, host: 'localhost', port: 0, isProd: false, keptDir });
    try {
      server.start(0);
    } finally {
      console.info = info;
    }
    base = (server as unknown as { server: { url: URL } }).server.url.href.replace(/\/$/, '');
  });
  afterAll(() => {
    for (const socket of sockets) socket.close();
    server.stop();
  });

  test('a file that a later build removed is served while a page that loaded from its build is open', async () => {
    const first = build({ 'main-1.js': 'main 1', 'page-1.js': 'page 1', 'shared.js': 'shared' });
    expect(readdirSync(keptDir).sort()).toEqual(['main-1.js', 'page-1.js', 'shared.js']);
    const open = await page(first);
    expect(open.messages).toEqual([]);

    const second = build({ 'main-2.js': 'main 2', 'page-2.js': 'page 2', 'shared.js': 'shared' });
    expect(second).not.toBe(first);
    expect(await text('/page-1.js')).toBe('page 1');
    expect(await text('/page-2.js')).toBe('page 2');
    expect(await text('/shared.js')).toBe('shared');
    // A build no page is open on is not kept beyond the next one
    build({ 'main-3.js': 'main 3', 'page-3.js': 'page 3', 'shared.js': 'shared' });
    expect(await text('/page-1.js')).toBe('page 1');
    expect(await text('/page-2.js')).toBe('404');
    expect(readdirSync(keptDir).sort()).toEqual(['main-1.js', 'main-3.js', 'page-1.js', 'page-3.js', 'shared.js']);

    // The page closes: its build's files go
    await closed(open.socket);
    expect(await text('/page-1.js')).toBe('404');
    expect(readdirSync(keptDir).sort()).toEqual(['main-3.js', 'page-3.js', 'shared.js']);
  });

  test('a page whose build is no longer kept, or that left before the last update, reloads as it connects', async () => {
    const current = build({ 'main-4.js': 'main 4' });
    expect((await page(current)).messages).toEqual([]);
    // It loaded from a build whose files are gone
    expect((await page('gone.1', current)).messages).toEqual(['reload']);
    // It was away while an update went out
    const next = build({ 'main-5.js': 'main 5' });
    expect((await page(current, current)).messages).toEqual(['reload']);
    // It ran every update: it stays, and its build's files with it
    expect((await page(current, next)).messages).toEqual([]);
  });

  test('stopping the server removes the folder', () => {
    server.stop();
    expect(existsSync(keptDir)).toBe(false);
  });
});

describe('a request handler that fails', () => {
  // The options the server is started with (the method is private to the class, not to the test)
  const serveOptions = (isProd: boolean) =>
    (new DevServer({ distDir: dist, host: 'localhost', port: 0, isProd }) as any).createServeOptions(0);

  test("a bare 500, in production and in development: none of Bun's own pages, which name folders of the machine", async () => {
    for (const isProd of [true, false]) {
      const options = serveOptions(isProd);
      expect(options.development).toBe(false);
      const response: Response = options.error(new Error('boom at /secret/place.ts:1:1'));
      expect(response.status).toBe(500);
      expect(await response.text()).toBe('Internal Server Error');
    }
  });
});
