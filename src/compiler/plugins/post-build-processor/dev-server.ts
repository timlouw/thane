/**
 * Post-Build Processor — HTTP dev server
 */

import { copyFileSync, linkSync, mkdirSync, rmSync } from 'node:fs';
import { basename, dirname, join, extname, relative, resolve, sep } from 'node:path';
import type { Server } from 'bun';
import { consoleColors, ansi, getContentType, logger } from '../../utils/index.js';
import { compress } from './compression.js';
import type { HotUpdate } from '../../cli/hot-updates.js';
import { HOT_MODULE_PREFIX, HOT_PACKAGE_PREFIX } from '../component-precompiler/hot-modules.js';

const promptForPort = async (): Promise<number> => {
  process.stdout.write(`${ansi.yellow}Enter a different port number: ${ansi.reset}`);

  for await (const line of console) {
    const port = parseInt(line, 10);
    if (isNaN(port) || port < 1 || port > 65535) {
      logger.error('dev-server', 'Invalid port number. Please enter a number between 1 and 65535.');
      process.stdout.write(`${ansi.yellow}Enter a different port number: ${ansi.reset}`);
      continue;
    }
    return port;
  }

  return 4200; // fallback
};

export interface DevServerOptions {
  distDir: string;
  isProd?: boolean | undefined;
  useGzip?: boolean | undefined;
  port?: number | undefined;
  open?: boolean | undefined;
  host?: string | undefined;
  /**
   * Development: a folder outside `distDir` where the output files of earlier builds are kept for the open pages
   * that loaded from them (see `built`). Without it none are kept.
   */
  keptDir?: string | undefined;
}

/** What a page's socket says of the page: the build it loaded from, and the build of the last update it ran */
interface PageSocket {
  build: string;
  at: string;
  /** Set once the page is counted among its build's open pages */
  counted?: boolean;
}

const BROWSER_ERROR_SENTINEL = 'THANE_BROWSER_ERROR';

/** The topic every page's browser-event socket subscribes to: `reload`, or a rebuild's hot updates as JSON */
const RELOAD_TOPIC = 'thane-reload';

/**
 * The file a request path points at inside `distDir`, or null when the path is malformed or
 * leaves the directory. A URL pathname is percent-encoded (`My%20Logo.png`); it is decoded
 * before it is resolved, so file names with spaces or non-ASCII characters are found, and the
 * containment check runs on the decoded path, so an encoded `..%2F` cannot slip past it.
 */
export const resolveRequestPath = (distDir: string, pathname: string): string | null => {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const root = resolve(distDir);
  const requested = resolve(root, '.' + decoded);
  if (requested !== root && !requested.startsWith(root + sep)) return null;
  return requested;
};

type ResolvedBrowserLocation = {
  source: string;
  line: number;
  column: number;
};

type BrowserRelayMessage = {
  level: 'error' | 'pageerror' | 'unhandledrejection';
  pageUrl: string;
  args?: string[] | undefined;
  message?: string | undefined;
  source?: string | undefined;
  lineno?: number | undefined;
  colno?: number | undefined;
  stack?: string | undefined;
};

export class DevServer {
  private serverStarted = false;
  private server: Server<PageSocket> | null = null;
  private readonly serverPort: number;
  private readonly serverHost: string;
  private readonly autoOpen: boolean;
  private readonly options: DevServerOptions;
  /** The build the server serves now: `<this run of the server>.<its number>` */
  private build = '';
  private builds = 0;
  private readonly run = Date.now().toString(36);
  /** The output files of the current build and of each build an open page loaded from, by build */
  private readonly outputs = new Map<string, string[]>();
  /** How many open pages loaded from each build */
  private readonly pages = new Map<string, number>();
  /** The files in `keptDir` */
  private readonly kept = new Set<string>();

  constructor(options: DevServerOptions) {
    this.options = options;
    this.serverPort = options.port ?? 4200;
    this.serverHost = options.host ?? 'localhost';
    this.autoOpen = options.open ?? false;
  }

  get isStarted(): boolean {
    return this.serverStarted;
  }

  /** The build the server serves now, which the page script is written with (injectBrowserRelayScript) */
  get currentBuild(): string {
    return this.build;
  }

  /**
   * A build has written its output: `files` are their paths inside `distDir`. esbuild removes the files of the
   * build before that the new one did not write again, and a page that hot updates left open still loads from
   * them: a lazy route's chunk, by the name its build gave it. So each file is kept in `keptDir` (a hard link, or
   * a copy where that is another volume) for as long as a page that loaded from its build is open, and served
   * from there once it is gone from `distDir`.
   */
  built(files: readonly string[]): void {
    this.build = `${this.run}.${++this.builds}`;
    const { keptDir, distDir, isProd } = this.options;
    if (!keptDir || isProd) return;
    if (this.builds === 1) rmSync(keptDir, { recursive: true, force: true });
    this.outputs.set(this.build, [...files]);
    for (const file of files) {
      if (this.kept.has(file)) continue;
      const kept = join(keptDir, file);
      try {
        mkdirSync(dirname(kept), { recursive: true });
        try {
          linkSync(join(distDir, file), kept);
        } catch {
          copyFileSync(join(distDir, file), kept);
        }
        this.kept.add(file);
      } catch (error) {
        logger.verbose(`[dev-server] Could not keep ${file}: ${error instanceof Error ? error.message : error}`);
      }
    }
    this.prune();
  }

  /** Removes the kept files that neither the current build nor a build with an open page wrote */
  private prune(): void {
    const { keptDir } = this.options;
    if (!keptDir) return;
    const needed = new Set<string>();
    for (const [build, files] of this.outputs) {
      if (build === this.build || this.pages.has(build)) for (const file of files) needed.add(file);
      else this.outputs.delete(build);
    }
    for (const file of this.kept) {
      if (needed.has(file)) continue;
      this.kept.delete(file);
      rmSync(join(keptDir, file), { force: true });
    }
  }

  /**
   * Sends a rebuild's hot updates to every open page, which swaps the changed components (see runtime/hot.ts),
   * with the build they bring the page to
   */
  hotUpdate(updates: HotUpdate[]): void {
    if (!this.server || this.options.isProd) return;
    this.server.publish(RELOAD_TOPIC, JSON.stringify({ hot: updates, build: this.build }));
  }

  /** Reloads every page open on the development server (after a rebuild, or a changed asset or index.html) */
  reloadPages(): void {
    if (!this.server || this.options.isProd) {
      return;
    }

    this.server.publish(RELOAD_TOPIC, 'reload');
  }

  stop(): void {
    if (this.server) {
      this.server.stop(true);
      this.server = null;
    }
    if (this.options.keptDir && this.builds > 0) rmSync(this.options.keptDir, { recursive: true, force: true });

    this.serverStarted = false;
  }

  private logBrowserRelayMessage(message: BrowserRelayMessage): void {
    const summaryMessage = this.formatBrowserMessage(
      message.level,
      message.message ?? ((message.args ?? []).join(' ') || 'Unknown browser error'),
    );
    const location = this.formatBrowserLocation(
      this.resolveBrowserLocation(message.source, message.lineno, message.colno),
    );
    const stackLines = this.compactStackLines(message.stack, summaryMessage, location);

    console.error(`[${BROWSER_ERROR_SENTINEL}] ${summaryMessage}`);

    if (location) {
      console.error(`source ${location}`);
    }

    for (const line of stackLines) {
      console.error(`stack ${line}`);
    }

    console.error('');
  }

  private formatBrowserMessage(level: BrowserRelayMessage['level'], message: string): string {
    const normalized = message.trim();
    if (level === 'pageerror' && !/^Uncaught\s+/u.test(normalized)) {
      return `Uncaught ${normalized}`;
    }

    return normalized;
  }

  private resolveBrowserLocation(source?: string, line?: number, column?: number): ResolvedBrowserLocation | null {
    if (!source || line == null || column == null) {
      return null;
    }

    const generatedFilePath = this.resolveGeneratedFilePath(source);
    if (generatedFilePath) {
      return {
        source: this.normalizeGeneratedSource(generatedFilePath),
        line,
        column,
      };
    }

    return this.createFallbackLocation(source, line, column);
  }

  private createFallbackLocation(source: string, line: number, column: number): ResolvedBrowserLocation {
    let compactSource = source;
    try {
      const parsed = new URL(source);
      compactSource = basename(parsed.pathname) || parsed.pathname || parsed.href;
    } catch {
      compactSource = basename(source);
    }

    return {
      source: compactSource,
      line,
      column,
    };
  }

  private formatBrowserLocation(location: ResolvedBrowserLocation | null): string {
    if (!location) {
      return '';
    }

    return `${location.source}:${location.line}:${location.column}`;
  }

  private compactStackLines(stack?: string, summaryMessage?: string, sourceLocation?: string): string[] {
    if (!stack) {
      return [];
    }

    const normalizedSummary = (summaryMessage ?? '').toLowerCase();
    const lines: string[] = [];
    const seen = new Set<string>();

    for (const rawLine of stack.split(/\r?\n/u)) {
      const trimmed = rawLine.trim();
      if (!trimmed) {
        continue;
      }

      const compactLine = trimmed.replace(/^(?:at\s+)/u, 'at ');
      const normalizedLine = compactLine.toLowerCase();
      if (normalizedSummary && normalizedLine.includes(normalizedSummary)) {
        continue;
      }

      const rewrittenLine = this.rewriteStackLine(compactLine).replace(/\s+/gu, ' ');
      const stackLocation = this.extractStackLocation(rewrittenLine);
      if (!stackLocation || seen.has(stackLocation) || (sourceLocation && stackLocation === sourceLocation)) {
        continue;
      }

      seen.add(stackLocation);
      lines.push(`at ${stackLocation}`);
    }

    return lines;
  }

  private rewriteStackLine(line: string): string {
    const locationMatch = line.match(/(https?:\/\/[^\s)]+):(\d+):(\d+)/u);
    if (!locationMatch) {
      return line;
    }

    const [, source, lineNumber, columnNumber] = locationMatch;
    const resolved = this.resolveBrowserLocation(source, Number(lineNumber), Number(columnNumber));
    if (!resolved) {
      return line.replace(/\(https?:\/\/[^/]+\//gu, '(').replace(/^(?:https?:\/\/[^/]+\/)/u, '');
    }

    return line.replace(locationMatch[0], this.formatBrowserLocation(resolved));
  }

  private extractStackLocation(line: string): string | null {
    const inParensMatch = line.match(/\(([^()]+:\d+:\d+)\)/u);
    if (inParensMatch?.[1]) {
      return inParensMatch[1];
    }

    const directMatch = line.match(/(?:^|\s)([^\s()]+:\d+:\d+)$/u);
    if (directMatch?.[1]) {
      return directMatch[1];
    }

    return null;
  }

  private resolveGeneratedFilePath(source: string): string | null {
    try {
      const parsed = new URL(source);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return null;
      }

      return resolveRequestPath(this.options.distDir, parsed.pathname);
    } catch {
      return null;
    }
  }

  private normalizeGeneratedSource(generatedFilePath: string): string {
    const relativePath = relative(resolve(this.options.distDir), generatedFilePath);
    return relativePath.replace(/\\/gu, '/');
  }

  /** `build`: the build the page loads from (currentBuild), which it names when it connects */
  static injectBrowserRelayScript(html: string, build = ''): string {
    const script = `<script>
(() => {
  if (typeof window === 'undefined' || typeof WebSocket === 'undefined') return;
  // Components register for hot swapping (runtime/hot.ts); a hot update runs changed modules again, in
  // order, their imports read from the modules the page has loaded, and each one's new exports replace its
  // old ones for the modules run after it. Each update names the bindings it reads of each package, which
  // the page's modules must have registered ('*': the whole namespace), and the modules it imports with
  // import(), which the page must have loaded or hold the import of ('lazy:'). False: the page reloads instead.
  // The update of a module the page has not loaded (a page behind a lazy route) waits for it: the module tells
  // the page when it has loaded (hot.loaded), and its update runs then, reading the page's modules as they are
  // by then. The runtime is told which module runs, and when it has run: the global stylesheets a module
  // registers again replace the ones it registered before.
  const hot = (window.__thaneHot = {});
  const waiting = new Map();
  const lacks = (update, modules) =>
    Object.entries(update.needs || {}).some(([specifier, names]) => {
      const bindings = modules.get('pkg:' + specifier);
      return !bindings || names.some((name) => (name === '*' ? !modules.has('pkg*:' + specifier) : !(name in bindings)));
    }) || (update.lazy || []).some((key) => !modules.has(key) && !modules.has('lazy:' + key));
  const run = (update, modules) => {
    const require = (id) => {
      const key = id.startsWith('${HOT_PACKAGE_PREFIX}')
        ? 'pkg:' + id.slice(${HOT_PACKAGE_PREFIX.length})
        : id.slice(${HOT_MODULE_PREFIX.length});
      if (!modules.has(key)) throw new Error('not loaded in the page: ' + key);
      return modules.get(key);
    };
    const module = { exports: {} };
    hot.running = update.key;
    try {
      new Function('require', 'module', 'exports', update.code)(require, module, module.exports);
    } finally {
      hot.running = undefined;
    }
    if (hot.ran) hot.ran(update.key);
    modules.set(update.key, module.exports);
  };
  const failed = (error) => console.error('[thane] a hot update failed, so the page reloads:', error);
  // What a module that ran again imports with import(): the module as the page has it now, loaded first, with
  // the import its first run registered, when the page does not have it yet
  hot.import = (key) => {
    const modules = window.__thaneModules;
    if (modules.has(key)) return Promise.resolve(modules.get(key));
    const load = modules.get('lazy:' + key);
    return load
      ? load().then((loaded) => modules.get(key) || loaded)
      : Promise.reject(new Error('not loaded in the page: ' + key));
  };
  hot.loaded = (key) => {
    const update = waiting.get(key);
    if (!update) return;
    waiting.delete(key);
    try {
      if (lacks(update, window.__thaneModules)) throw new Error('the page lacks what ' + key + ' reads');
      run(update, window.__thaneModules);
    } catch (error) {
      failed(error);
      location.reload();
    }
  };
  const applyHotUpdates = (updates) => {
    const modules = window.__thaneModules;
    if (!Array.isArray(updates) || !modules) return false;
    const loaded = [];
    for (const update of updates) {
      if (modules.has(update.key)) loaded.push(update);
      else waiting.set(update.key, update);
    }
    if (loaded.some((update) => lacks(update, modules))) return false;
    try {
      for (const update of loaded) run(update, modules);
      return true;
    } catch (error) {
      failed(error);
      return false;
    }
  };
  const queue = [];
  // The page names the build it loaded from, and the build of the last update it ran: the server keeps the
  // files of the first for it, and reloads a page that left before an update
  const built = ${JSON.stringify(build)};
  let at = built;
  const url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/__thane-browser-events';
  let socket;

  const serialize = (value) => {
    if (value instanceof Error) {
      return value.stack || value.message || String(value);
    }
    if (typeof value === 'string') return value;
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  };

  const send = (payload) => {
    const message = JSON.stringify({ ...payload, pageUrl: location.href });
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(message);
      return;
    }
    queue.push(message);
  };

  const connect = () => {
    socket = new WebSocket(url + '?build=' + encodeURIComponent(built) + '&at=' + encodeURIComponent(at));
    socket.addEventListener('open', () => {
      while (queue.length > 0) {
        const message = queue.shift();
        if (message) socket.send(message);
      }
    });
    socket.addEventListener('message', (event) => {
      if (event.data === 'reload') return location.reload();
      const message = JSON.parse(event.data);
      if (applyHotUpdates(message.hot)) at = message.build;
      else location.reload();
    });
    socket.addEventListener('close', () => {
      setTimeout(connect, 500);
    });
  };

  connect();

  const originalError = console.error.bind(console);
  console.error = (...args) => {
    send({ level: 'error', args: args.map(serialize) });
    originalError(...args);
  };

  window.addEventListener('error', (event) => {
    send({
      level: 'pageerror',
      message: event.message,
      source: event.filename,
      lineno: event.lineno,
      colno: event.colno,
      stack: event.error && event.error.stack ? String(event.error.stack) : undefined,
    });
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    send({
      level: 'unhandledrejection',
      message: reason instanceof Error ? reason.message : serialize(reason),
      stack: reason instanceof Error && reason.stack ? String(reason.stack) : undefined,
    });
  });
})();
</script>`;

    if (html.includes('</head>')) {
      return html.replace('</head>', `${script}</head>`);
    }
    return `${script}${html}`;
  }

  private createServeOptions(port: number): Bun.Serve.Options<PageSocket> {
    const { distDir, isProd, useGzip } = this.options;

    // Pre-resolve the canonical dist root for path-traversal checks
    const canonicalDistDir = resolve(distDir);

    const compressAndRespond = async (
      filePath: string,
      req: Request,
      contentType: string,
      cacheControl: string,
    ): Promise<Response> => {
      const acceptEncoding = req.headers.get('accept-encoding') ?? '';
      // Images, audio, video and woff fonts are compressed formats already
      const canCompress =
        useGzip &&
        !contentType.startsWith('image/') &&
        !contentType.startsWith('video/') &&
        !contentType.startsWith('audio/') &&
        !contentType.startsWith('font/woff');

      const headers: Record<string, string> = {
        'Content-Type': contentType,
        'Cache-Control': cacheControl,
      };

      if (canCompress) {
        headers['Vary'] = 'Accept-Encoding';
        const raw = await Bun.file(filePath).bytes();
        const encoding = acceptEncoding.includes('br') ? 'br' : acceptEncoding.includes('gzip') ? 'gzip' : null;

        if (encoding) {
          headers['Content-Encoding'] = encoding;
          return new Response(await compress(raw, encoding, isProd), { headers });
        }
      }

      return new Response(Bun.file(filePath), { headers });
    };

    return {
      port,
      hostname: this.serverHost,
      // Production answers a failing request with a bare 500: Bun's development error page shows the
      // stack, which a served production build must not do
      ...(isProd
        ? {
            development: false,
            error: () => new Response('Internal Server Error', { status: 500 }),
          }
        : {
            development: {
              hmr: true,
            },
          }),
      fetch: async (req: Request, server) => {
        const url = new URL(req.url);
        const requestedUrl = url.pathname;

        if (!isProd && requestedUrl === '/__thane-browser-events') {
          const data: PageSocket = {
            build: url.searchParams.get('build') ?? '',
            at: url.searchParams.get('at') ?? '',
          };
          if (server.upgrade(req, { data })) {
            return undefined;
          }
          return new Response('WebSocket upgrade failed', { status: 400 });
        }

        const requestedPath = resolveRequestPath(canonicalDistDir, requestedUrl);
        if (requestedPath === null) {
          return new Response('Forbidden', { status: 403 });
        }

        const indexPath = join(canonicalDistDir, 'index.html');
        const hasFileExtension = extname(requestedUrl).length > 0;

        try {
          const file = Bun.file(requestedPath);
          if (await file.exists()) {
            const stat = await file.stat();
            if (stat?.isFile()) {
              // Development files are revalidated: an asset keeps its name when it is edited, and so
              // does every output file under --no-hash-file-names, and a reloaded page must see the change
              return await compressAndRespond(
                requestedPath,
                req,
                getContentType(requestedUrl),
                isProd ? 'public, max-age=31536000, immutable' : 'no-cache',
              );
            }
          }
        } catch {
          // Not a readable file: answered below like a missing one
        }

        // A file of an earlier build, which a page that loaded from that build asks for
        const keptFile = relative(canonicalDistDir, requestedPath).replace(/\\/gu, '/');
        if (this.options.keptDir && this.kept.has(keptFile)) {
          return compressAndRespond(
            join(this.options.keptDir, keptFile),
            req,
            getContentType(requestedUrl),
            'no-cache',
          );
        }

        // A static route's own page, which a production build writes with the route's head in it
        if (!hasFileExtension) {
          const routePage = join(requestedPath, 'index.html');
          if (await Bun.file(routePage).exists())
            return compressAndRespond(routePage, req, getContentType(routePage), 'no-cache');
        }

        // Anything else that is not a file: a missing asset, or a client route served by index.html (if there is one)
        return hasFileExtension || !(await Bun.file(indexPath).exists())
          ? new Response('Not Found', { status: 404 })
          : compressAndRespond(indexPath, req, getContentType(indexPath), 'no-cache');
      },
      websocket: {
        open: (ws) => {
          const { build, at } = ws.data;
          // A page that left before the last update, or whose build's files are no longer kept, starts again
          if (at !== this.build || (this.options.keptDir && !this.outputs.has(build))) {
            ws.send('reload');
            return;
          }
          ws.subscribe(RELOAD_TOPIC);
          ws.data.counted = true;
          this.pages.set(build, (this.pages.get(build) ?? 0) + 1);
        },
        close: (ws) => {
          if (!ws.data.counted) return;
          const open = (this.pages.get(ws.data.build) ?? 1) - 1;
          if (open > 0) this.pages.set(ws.data.build, open);
          else this.pages.delete(ws.data.build);
          this.prune();
        },
        message: (_ws, rawMessage) => {
          try {
            const parsed = JSON.parse(rawMessage.toString()) as BrowserRelayMessage;
            this.logBrowserRelayMessage(parsed);
          } catch (error) {
            logger.verbose(
              `[browser] Failed to parse browser relay message: ${error instanceof Error ? error.message : error}`,
            );
          }
        },
      },
    };
  }

  start(port: number = this.serverPort): void {
    try {
      this.server = Bun.serve(this.createServeOptions(port));

      if (!this.options.isProd) {
        console.info(
          consoleColors.cyan,
          'Development server: open pages update after each rebuild; browser errors are relayed here',
        );
        console.info(consoleColors.cyan, `Watch terminal for ${BROWSER_ERROR_SENTINEL}`);
      }
      console.info(consoleColors.yellow, `Server running at ${this.server.url.href}`);
      console.info('');
      console.info('');
      this.serverStarted = true;

      if (this.autoOpen) {
        const url = this.server.url.href;
        // Cross-platform browser open — use spawn with arg array to avoid injection
        const { platform } = process;
        const cmd = platform === 'win32' ? 'cmd' : platform === 'darwin' ? 'open' : 'xdg-open';
        const args = platform === 'win32' ? ['/c', 'start', '', url] : [url];
        import('node:child_process')
          .then(({ spawn }) => {
            const child = spawn(cmd, args, { stdio: 'ignore', detached: true });
            child.unref();
          })
          .catch(() => {});
      }
    } catch (err: unknown) {
      const error = err as Error & { code?: string };
      if (error.code === 'EADDRINUSE') {
        logger.error('dev-server', `Port ${port} is already in use.`);
        // No terminal to ask for another port: a script or an agent started the server, and would wait for ever
        if (!process.stdin.isTTY) {
          logger.error('dev-server', 'Start it on a free port: --port <number>.');
          process.exit(1);
        }
        void promptForPort().then((newPort) => this.start(newPort));
      } else {
        throw err;
      }
    }
  }
}
