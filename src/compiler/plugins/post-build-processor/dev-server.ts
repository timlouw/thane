/**
 * Post-Build Processor — HTTP dev server
 */

import { randomBytes } from 'node:crypto';
import { copyFileSync, linkSync, mkdirSync, rmSync } from 'node:fs';
import { hostname as machineName } from 'node:os';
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
  // No file has a NUL in its name, and the file system throws for one
  if (decoded.includes('\0')) return null;
  const root = resolve(distDir);
  const requested = resolve(root, '.' + decoded);
  if (requested !== root && !requested.startsWith(root + sep)) return null;
  return requested;
};

/** The addresses that stand for every network interface of the machine */
const EVERY_INTERFACE = new Set(['0.0.0.0', '::', '[::]']);

/**
 * Whether the server answers a request that names it as `host`: the value of a `Host` header, with or without a
 * port. It answers to `localhost` and the names under it, to an IP address, and to `names` (what `--host` gave).
 * Any other name is one that somebody else's DNS can point at this machine, and a page of that name would be
 * the server's own page to the browser: it could read every file the server has.
 */
export const isAllowedHost = (host: string | null, names: ReadonlySet<string> = new Set()): boolean => {
  if (!host) return false;
  let name: string;
  try {
    name = new URL(`http://${host}`).hostname;
  } catch {
    return false;
  }
  return (
    name === 'localhost' ||
    name.endsWith('.localhost') ||
    name.startsWith('[') ||
    /^\d+\.\d+\.\d+\.\d+$/.test(name) ||
    names.has(name)
  );
};

type ResolvedBrowserLocation = {
  source: string;
  line: number;
  column: number;
};

/** A message a page relays, as the server prints it */
export interface BrowserRelayMessage {
  level: 'error' | 'pageerror' | 'unhandledrejection';
  message?: string | undefined;
  source?: string | undefined;
  lineno?: number | undefined;
  colno?: number | undefined;
  stack?: string | undefined;
}

/** The longest text of a relayed message, and of its stack, that is sent and printed, in characters */
const RELAY_TEXT_LIMIT = 8000;
/** The most stack lines of a relayed message that are printed */
const RELAY_STACK_LINES = 30;
/** What a terminal reads as a command and not as text: the control characters, apart from the newline and the tab */
const CONTROL_CHARACTERS = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/gu;

const relayText = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const text = value.replace(CONTROL_CHARACTERS, '');
  return text.length > RELAY_TEXT_LIMIT ? `${text.slice(0, RELAY_TEXT_LIMIT)}…` : text;
};

const relayNumber = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;

/**
 * What the server prints of a message that came over a page's socket, or null when it is not a relayed message.
 * The text is the page's, and through the page anybody's: only the fields the server knows are read, each as
 * the type it has, without the characters a terminal would obey and up to a length.
 */
export const readRelayMessage = (raw: string): BrowserRelayMessage | null => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const { level, message, source, lineno, colno, stack } = parsed as Record<string, unknown>;
  if (level !== 'error' && level !== 'pageerror' && level !== 'unhandledrejection') return null;
  return {
    level,
    message: relayText(message),
    // One line: a file's address
    source: relayText(source)?.replace(/\s+/gu, ' '),
    lineno: relayNumber(lineno),
    colno: relayNumber(colno),
    stack: relayText(stack),
  };
};

export class DevServer {
  private serverStarted = false;
  private server: Server<PageSocket> | null = null;
  private readonly serverPort: number;
  private readonly serverHost: string;
  private readonly autoOpen: boolean;
  private readonly options: DevServerOptions;
  /** The names, apart from `localhost` and IP addresses, that a request may give the server (isAllowedHost) */
  private readonly hostNames: ReadonlySet<string>;
  /**
   * This run of the server, in random characters: a build's name starts with it, and a page's socket has to name
   * the build the page loads from. So only a page that could read the HTML the server sent is sent updates,
   * and has its messages printed.
   */
  private readonly run = randomBytes(16).toString('base64url');
  /** The build the server serves now: `<this run of the server>.<its number>` */
  private build = `${this.run}.0`;
  private builds = 0;
  /** The output files of the current build and of each build an open page loaded from, by build */
  private readonly outputs = new Map<string, string[]>();
  /** How many open pages loaded from each build */
  private readonly pages = new Map<string, number>();
  /** The files in `keptDir` */
  private readonly kept = new Set<string>();
  /** The files of the build that are named by their content (namedByContent) */
  private contentNamed: ReadonlySet<string> = new Set();

  constructor(options: DevServerOptions) {
    this.options = options;
    this.serverPort = options.port ?? 4200;
    this.serverHost = options.host ?? 'localhost';
    this.autoOpen = options.open ?? false;
    // The name --host gave, and on every interface the machine's own name, which other devices open it by
    const machine = machineName().toLowerCase();
    this.hostNames = new Set(
      EVERY_INTERFACE.has(this.serverHost) ? [machine, `${machine}.local`] : [this.serverHost.toLowerCase()],
    );
  }

  get isStarted(): boolean {
    return this.serverStarted;
  }

  /** The build the server serves now, which the page script is written with (injectBrowserRelayScript) */
  get currentBuild(): string {
    return this.build;
  }

  /**
   * The output files of the build whose names carry the hash of their content (`main-k3jd92ls.js`), by their
   * paths inside `distDir`: another content has another name, so a production server lets a browser keep one
   * for a year. The build says which they are. A name does not: an asset may be called `team-building.jpg`.
   */
  namedByContent(files: readonly string[]): void {
    this.contentNamed = new Set(files);
  }

  /**
   * A build has written its output: `files` are their paths inside `distDir`. The bundler removes the files of the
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
    const summaryMessage = this.formatBrowserMessage(message.level, message.message || 'Unknown browser error');
    const location = this.formatBrowserLocation(
      this.resolveBrowserLocation(message.source, message.lineno, message.colno),
    );
    const stackLines = this.compactStackLines(message.stack, summaryMessage, location);

    // A message's further lines are indented: none of them reads as a line of the server's own
    console.error(`[${BROWSER_ERROR_SENTINEL}] ${summaryMessage.replace(/\n/gu, '\n  ')}`);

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
      if (lines.length === RELAY_STACK_LINES) break;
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

  // The server prints this much of a text at most
  const clip = (text) => (typeof text === 'string' && text.length > ${RELAY_TEXT_LIMIT} ? text.slice(0, ${RELAY_TEXT_LIMIT}) + '…' : text);

  const send = (payload) => {
    const message = JSON.stringify({ ...payload, message: clip(payload.message), stack: clip(payload.stack) });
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
    send({ level: 'error', message: args.map(serialize).join(' ') });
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
        // A file is what its Content-Type says, whatever its bytes look like
        'X-Content-Type-Options': 'nosniff',
      };
      // Development files are for the server's own pages: a page of another origin cannot load one as its script
      if (!isProd) headers['Cross-Origin-Resource-Policy'] = 'same-origin';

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
        // Before the address is read: it is made of the Host header, and is no address when that is no host
        const host = req.headers.get('host');
        if (!isAllowedHost(host, this.hostNames)) {
          return new Response(
            'Forbidden: this server answers to localhost, to an IP address and to the name --host gives it.',
            { status: 403 },
          );
        }
        const url = new URL(req.url);
        const requestedUrl = url.pathname;

        if (!isProd && requestedUrl === '/__thane-browser-events') {
          // A page of any origin can open a socket to any server: only a page this server sent is let in
          const origin = req.headers.get('origin');
          if (!origin || !URL.canParse(origin) || new URL(origin).host !== host!.toLowerCase()) {
            return new Response('Forbidden', { status: 403 });
          }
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
        /** Whether `path` is a file; a path the file system refuses (too long, or a name it does not allow) is none */
        const isFile = async (path: string): Promise<boolean> => {
          try {
            return (await Bun.file(path).stat()).isFile();
          } catch {
            return false;
          }
        };

        if (await isFile(requestedPath)) {
          // Development files are revalidated: an asset keeps its name when it is edited, and so does an
          // entry file under --no-hash-file-names, and a reloaded page must see the change. In production a
          // file is kept for a year when its name carries the hash of its content, and revalidated otherwise.
          const named = this.contentNamed.has(relative(canonicalDistDir, requestedPath).replace(/\\/gu, '/'));
          try {
            return await compressAndRespond(
              requestedPath,
              req,
              getContentType(requestedUrl),
              isProd && named ? 'public, max-age=31536000, immutable' : 'no-cache',
            );
          } catch {
            // A build removed it meanwhile: answered below like a missing one
          }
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
          if (await isFile(routePage)) return compressAndRespond(routePage, req, getContentType(routePage), 'no-cache');
        }

        // Anything else that is not a file: a missing asset, or a client route served by index.html (if there is one)
        return hasFileExtension || !(await isFile(indexPath))
          ? new Response('Not Found', { status: 404 })
          : compressAndRespond(indexPath, req, getContentType(indexPath), 'no-cache');
      },
      websocket: {
        // A page clips what it sends (the page script's clip), so a message of a megabyte is not a page's
        maxPayloadLength: 1024 * 1024,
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
        message: (ws, rawMessage) => {
          // Only a page that named its build, which it read from the HTML, has its messages printed
          if (!ws.data.counted) return;
          const message = readRelayMessage(rawMessage.toString());
          if (message) this.logBrowserRelayMessage(message);
          else logger.verbose('[browser] A message from a page was not a relayed error, and was not printed');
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
      if (EVERY_INTERFACE.has(this.serverHost)) {
        console.info(
          consoleColors.yellow,
          'It listens on every network interface (--host): other devices on this network can open it.',
        );
      }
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
