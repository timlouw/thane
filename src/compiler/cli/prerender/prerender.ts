/**
 * `thane build --prerender`: after the build, each page it wrote is opened in a browser, and written again with
 * the content the app showed on it (page.ts). The pages are served from the output folder on this machine alone,
 * and the browser reaches nothing else: what the app asks a server for (its API, another site, a WebSocket) is
 * left without an answer, so a page is written as the app shows it while its data loads, and a build calls no
 * backend.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join, resolve, sep } from 'node:path';
import { minifyStylesheet } from '../../bundler.js';
import { getContentType } from '../../utils/index.js';
import { findBrowser, launchBrowser, NO_BROWSER, NoAnswer, type Browser } from './browser.js';
import { prerenderedPage, READ_PAGE, verdict, type Snapshot } from './page.js';

/** One page of the build: a route without parameters, or the one page of an app without routes */
export interface PrerenderPage {
  /** The route's path: `/about` */
  route: string;
  /** The page's file, from the output folder: `about/index.html` */
  file: string;
}

export interface PrerenderOptions {
  distDir: string;
  /** The path the app is deployed under: `/`, or `/docs/` */
  base: string;
  pages: PrerenderPage[];
}

export interface PrerenderResult {
  /** The files written with their content */
  written: string[];
  /** What the build's user should know: a page left as it was and why, a request left without an answer */
  notes: string[];
}

/** The page a host serves for the paths without a page of their own (a route with a parameter): the plain one */
export const FALLBACK_PAGE = '200.html';

/** How long a page gets to come to rest, and how long without a request counts as rest */
const SETTLE_TIMEOUT = 20_000;
const QUIET = 300;
const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/**
 * Run in each opened page, and in each of its workers, before its own scripts: what would reach a server past the
 * requests the build holds gets no answer, as such a request. A `WebSocket` never opens. A service worker and a
 * shared worker live outside the page, where the build does not see their requests: a service worker's
 * registration never settles, and a shared worker never starts.
 */
export const HELD_BACK = `(() => {
  class WebSocket extends EventTarget {
    constructor(url) {
      super();
      this.url = String(url);
      this.readyState = 0;
      this.protocol = '';
      this.extensions = '';
      this.bufferedAmount = 0;
      this.binaryType = 'blob';
      this.onopen = this.onmessage = this.onerror = this.onclose = null;
    }
    send() {}
    close() {}
  }
  ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED'].forEach((name, value) => {
    Object.defineProperty(WebSocket, name, { value, enumerable: true });
    Object.defineProperty(WebSocket.prototype, name, { value, enumerable: true });
  });
  Object.defineProperty(globalThis, 'WebSocket', { value: WebSocket, writable: true, configurable: true });
  if (typeof ServiceWorkerContainer !== 'undefined') {
    ServiceWorkerContainer.prototype.register = function register() {
      return new Promise(() => {});
    };
  }
  if (typeof SharedWorker !== 'undefined') {
    class SharedWorker extends EventTarget {
      constructor() {
        super();
        this.port = new MessageChannel().port1;
        this.onerror = null;
      }
    }
    Object.defineProperty(globalThis, 'SharedWorker', { value: SharedWorker, writable: true, configurable: true });
  }
})()`;

/** The file of the output folder a path of the site is, or undefined: `/about` is `about/index.html` */
export const fileAt = (distDir: string, base: string, pathname: string): string | undefined => {
  const prefix = base.replace(/\/+$/, '');
  if (prefix && pathname !== prefix && !pathname.startsWith(prefix + '/')) return undefined;
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname.slice(prefix.length) || '/');
  } catch {
    return undefined;
  }
  const root = resolve(distDir);
  const requested = resolve(root, '.' + decoded);
  if (requested !== root && !requested.startsWith(root + sep)) return undefined;
  for (const file of [requested, join(requested, 'index.html')]) {
    if (existsSync(file) && statSync(file).isFile()) return file;
  }
  return undefined;
};

/** Serves the output folder to the build's browser, on this machine alone */
const serveFolder = async (distDir: string, base: string): Promise<{ origin: string; close(): Promise<void> }> => {
  const server: Server = createServer((request, response) => {
    const file = fileAt(distDir, base, new URL(request.url ?? '/', 'http://localhost').pathname);
    if (!file) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { 'Content-Type': getContentType(file), 'Cache-Control': 'no-store' });
    response.end(readFileSync(file));
  });
  await new Promise<void>((listening) => server.listen(0, '127.0.0.1', listening));
  return {
    origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () =>
      new Promise((closed) => {
        server.closeAllConnections();
        server.close(() => closed());
      }),
  };
};

/** The workers of a page are attached to it, and wait before their first script until the build lets them go */
const AUTO_ATTACH = { autoAttach: true, waitForDebuggerOnStart: true, flatten: true };

/**
 * Opens one page in the browser, waits until it has come to rest, and reads it. A dialog the page opens is closed
 * at once. A page that stops answering the browser (a script that does not end, a request it waits for without
 * going on) gives no snapshot: it stays as the build wrote it, and a note says so.
 */
const readPage = async (
  browser: Browser,
  origin: string,
  path: string,
  isFile: (pathname: string) => boolean,
  notes: string[],
): Promise<Snapshot | undefined> => {
  const tab = await browser.newTab();
  try {
    /** The page's requests that have not ended, each with its address, but for those held without an answer */
    const running = new Map<string, string>();
    /** The addresses held without an answer */
    const held = new Set<string>();
    /** The workers the page started, by the request of each one's script, which bears the worker's id */
    const workers = new Set<string>();
    const unanswered = new Set<string>();
    let loaded = false;
    let lastChange = Date.now();

    tab.on('Page.loadEventFired', () => {
      loaded = true;
      lastChange = Date.now();
    });
    const ended = ({ requestId }: { requestId: string }): void => {
      if (running.delete(requestId)) lastChange = Date.now();
    };
    tab.on('Network.requestWillBeSent', ({ requestId, request }: { requestId: string; request: { url: string } }) => {
      if (!held.has(request.url) && !workers.has(requestId)) running.set(requestId, request.url);
      lastChange = Date.now();
    });
    tab.on('Network.loadingFinished', ended);
    // A worker's script is loaded on the worker's own side, which reports its end there: the request has done
    // its part here once the worker is there (it is, also when its script fails to load)
    tab.on(
      'Target.attachedToTarget',
      ({ sessionId, targetInfo }: { sessionId: string; targetInfo: { targetId: string; type: string } }) => {
        workers.add(targetInfo.targetId);
        ended({ requestId: targetInfo.targetId });
        // A worker waits until it has what the page has (HELD_BACK), and its own workers are attached as it is
        void (async () => {
          try {
            if (targetInfo.type === 'worker') {
              await tab.send('Runtime.evaluate', { expression: HELD_BACK }, sessionId);
            }
            await tab.send('Target.setAutoAttach', AUTO_ATTACH, sessionId);
          } finally {
            await tab.send('Runtime.runIfWaitingForDebugger', {}, sessionId);
          }
        })().catch(() => undefined);
      },
    );
    tab.on('Network.loadingFailed', ended);
    tab.on('Runtime.exceptionThrown', ({ exceptionDetails }: { exceptionDetails: any }) => {
      const text = exceptionDetails?.exception?.description ?? exceptionDetails?.text ?? 'an error';
      notes.push(`${path}: the page threw while the build had it open: ${String(text).split('\n')[0]}`);
    });
    // A dialog stops the page until it is answered: no one is there to answer it but the build
    tab.on('Page.javascriptDialogOpening', ({ type, message }: { type: string; message: string }) => {
      if (type !== 'beforeunload') {
        notes.push(`${path}: the page opened a dialog (${type} ${JSON.stringify(message)}), which the build closed`);
      }
      void tab.send('Page.handleJavaScriptDialog', { accept: type === 'beforeunload' }).catch(() => undefined);
    });
    tab.on(
      'Fetch.requestPaused',
      (paused: { requestId: string; networkId?: string; resourceType: string; request: { url: string } }) => {
        const url = new URL(paused.request.url);
        const own = url.origin === origin;
        const asked = /^(XHR|Fetch|EventSource)$/.test(paused.resourceType);
        lastChange = Date.now();
        if (/^(data|blob|about):$/.test(url.protocol) || (own && (!asked || isFile(url.pathname)))) {
          void tab.send('Fetch.continueRequest', { requestId: paused.requestId }).catch(() => undefined);
        } else if (asked) {
          // What the app asks a server for stays without an answer: the page is read while that data loads.
          // Held by its address, and not by its id: a request to another origin is stopped at its preflight,
          // which has an id of its own, and the request that waits for it would count as running to the limit
          unanswered.add(own ? url.pathname : url.origin);
          held.add(paused.request.url);
          for (const [id, address] of running) if (address === paused.request.url) running.delete(id);
        } else {
          // Another site's script, stylesheet, font or image: the page loads without it
          void tab
            .send('Fetch.failRequest', { requestId: paused.requestId, errorReason: 'BlockedByClient' })
            .catch(() => undefined);
        }
      },
    );

    await tab.send('Page.enable');
    await tab.send('Runtime.enable');
    await tab.send('Network.enable');
    await tab.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
    await tab.send('Target.setAutoAttach', AUTO_ATTACH);
    await tab.send('Page.addScriptToEvaluateOnNewDocument', { source: HELD_BACK });
    await tab.send('Page.navigate', { url: origin + path });

    const started = Date.now();
    while (!(loaded && running.size === 0 && Date.now() - lastChange >= QUIET)) {
      // The build has failed on another page, and closed the browser
      if (tab.lost) throw tab.lost;
      if (Date.now() - started > SETTLE_TIMEOUT) {
        const waiting = [
          ...new Set([...running.values()].map((address) => address.replace(/^(data:[^;,]*).*$/s, '$1…'))),
        ];
        const named =
          waiting.length > 0 ? ` (${waiting.slice(0, 3).join(', ')}${waiting.length > 3 ? ', …' : ''})` : '';
        notes.push(`${path}: still loading after ${SETTLE_TIMEOUT / 1000} s${named}, and written as it was then`);
        break;
      }
      await pause(25);
    }

    const { result, exceptionDetails } = await tab.send('Runtime.evaluate', {
      expression: READ_PAGE,
      returnByValue: true,
    });
    if (exceptionDetails) throw new Error(`--prerender could not read ${path}: ${exceptionDetails.text}`);
    if (unanswered.size > 0) {
      notes.push(`${path}: written while it waits for ${[...unanswered].sort().join(', ')} (a build asks no server)`);
    }
    return JSON.parse(result.value as string) as Snapshot;
  } catch (error) {
    if (!(error instanceof NoAnswer)) throw error;
    notes.push(
      `${path}: left as it was, as the page stopped answering (${error.message}): a script that does not end, ` +
        `or one that waits for a request without going on`,
    );
    return undefined;
  } finally {
    await tab.close();
  }
};

/**
 * Runs `job` over `items`, a few at a time, and gives the results in the items' order. At the first job that
 * fails, `stop` is called and no job starts; once the jobs under way have ended, that first failure is thrown.
 */
const inTurns = async <T, R>(
  items: T[],
  atOnce: number,
  job: (item: T) => Promise<R>,
  stop: () => void,
): Promise<R[]> => {
  const results: R[] = [];
  let next = 0;
  let failure: { error: unknown } | undefined;
  const worker = async (): Promise<void> => {
    while (next < items.length && !failure) {
      const index = next++;
      try {
        results[index] = await job(items[index]!);
      } catch (error) {
        if (failure) continue;
        failure = { error };
        stop();
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(atOnce, items.length) }, worker));
  if (failure) throw failure.error;
  return results;
};

/**
 * Writes each page of the build with the content the app shows on it. Every page is read before one is written,
 * so that each is opened as the build left it. A page the app left when it was opened (a guard, a redirect), or
 * on which it showed its notFound or error page, stays as it was (see verdict), and so does one without a
 * `<body>`. The plain page is kept as `200.html`, for a host to serve for the paths that have no page.
 *
 * @throws when the machine has no browser, or the browser cannot be started
 */
export const prerender = async (options: PrerenderOptions): Promise<PrerenderResult> => {
  const { distDir, pages } = options;
  const basePath = options.base.replace(/\/+$/, '');
  const executable = findBrowser();
  if (!executable) throw new Error(NO_BROWSER);

  const plain = new Map(pages.map((page) => [page.file, readFileSync(join(distDir, page.file), 'utf8')]));
  const notes: string[] = [];
  const server = await serveFolder(distDir, options.base);
  let snapshots: Array<Snapshot | undefined>;
  try {
    const browser = await launchBrowser(executable, server.origin);
    try {
      const isFile = (pathname: string): boolean => fileAt(distDir, options.base, pathname) !== undefined;
      // A page that fails the build ends the browser, and with it the reads of the others
      snapshots = await inTurns(
        pages,
        4,
        (page) => readPage(browser, server.origin, basePath + page.route, isFile, notes),
        () => void browser.close(),
      );
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }

  // A stylesheet that goes into a page goes minified, as the build's own output is
  const sheets = new Map<string, string>();
  for (const name of readdirSync(distDir, { recursive: true, encoding: 'utf8' })) {
    if (!/\.css$/i.test(name)) continue;
    const file = resolve(distDir, name);
    // A stylesheet the bundler does not read goes in as it is
    sheets.set(file, await minifyStylesheet(file).catch(() => readFileSync(file, 'utf8')));
  }
  const read = (path: string): string | undefined => {
    const file = fileAt(distDir, options.base, path);
    if (!file || !/\.css$/i.test(file)) return undefined;
    // Windows finds a file under a name in another case than the folder lists it by
    return sheets.get(file) ?? readFileSync(file, 'utf8');
  };
  const written: string[] = [];
  const keptStylesheets = new Set<string>();
  for (const [index, page] of pages.entries()) {
    const snapshot = snapshots[index];
    const path = basePath + page.route;
    if (!snapshot) continue;
    const { write, note } = verdict(snapshot, path);
    if (note) notes.push(note);
    if (!write) continue;
    const result = prerenderedPage(plain.get(page.file)!, snapshot, path, read);
    if (!result) {
      notes.push(`${path}: left as it was, as its page has no <head> and <body> to write the content into`);
      continue;
    }
    for (const sheet of result.kept) keptStylesheets.add(sheet);
    await writeFile(join(distDir, page.file), result.html, 'utf8');
    written.push(page.file);
  }
  for (const sheet of keptStylesheets) {
    notes.push(`${sheet}: too large to go into each page, so the pages wait for it before they paint`);
  }

  // The root page as the build wrote it, for the paths without a page of their own. It is written also when the
  // root page stays as it was (a redirect from `/`): a host is told to serve it, so it is always there
  const root = plain.get('index.html');
  const fallback = join(distDir, FALLBACK_PAGE);
  if (root !== undefined && !existsSync(fallback)) {
    await writeFile(fallback, root, 'utf8');
  }
  return { written, notes };
};
