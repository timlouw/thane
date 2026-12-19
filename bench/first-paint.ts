/**
 * First-paint lab: when a page first paints, and when its content shows, on a cold load. By default the page is
 * the benchmark's, served the way the official js-framework-benchmark server serves a framework.
 *
 *   bun bench/first-paint.ts <baseline> [<label>...] [--samples 50] [--only fresh|running] [--slow] [--latency 150]
 *                            [--http2] [--headed] [--busy-ok]
 *   bun bench/first-paint.ts --app <name>=<dir> [<name>=<dir>...] [--path /about] [--ready <selector>] [...]
 *
 * The official figure ("first paint", benchmark 43) is one cold load per run, which moves by more between two
 * runs than most changes are worth. The lab takes many loads of each label, the labels in turn in an order that
 * rotates, and compares load against load of the same round.
 *
 * What the official run does, and the lab does the same (the benchmark repository's `server/app.ts` and
 * `webdriver-ts/src/forkedBenchmarkRunnerSize.ts`):
 *
 * - The stylesheet is a chain: `/css/currentStyle.css` imports Bootstrap and `main.css`, so the page waits for
 *   two round trips of render-blocking CSS. Nothing under `/css` is compressed.
 * - Every other response of 1,024 bytes or more is compressed with brotli at its default quality, 11, for each
 *   request, synchronously on the server's one thread. A smaller one is sent as it is.
 * - A browser that has loaded nothing before opens `index.html` and waits for the network to be idle, clicks
 *   "Create 1,000 rows", checks the first row, and reads the page's `first-paint` entry.
 *
 * Each load reads three figures: `first-paint`, the official one; `first-contentful-paint`, the first frame with
 * text or an image; and the largest contentful paint before any input, which is Lighthouse's LCP.
 *
 * Each sample has a browser of its own, so every cache is cold, and the lab takes the figures two ways:
 *
 * - `fresh`: the load is the first thing a browser just started does, as in the official run. The figure then
 *   holds the browser's own first frame. On a Windows desktop that is most of it: the page has loaded after
 *   25 ms and its first paint comes after 240 to 300 ms, in two clusters 50 ms apart that the page has no part in.
 * - `running`: the browser has drawn a blank page before the load. The figure is the page's own, about 45 ms on
 *   the same desktop, and it is the one that shows what a change to the page did.
 *
 * `--slow` slows the page's network and processor as Lighthouse's mobile run does when it applies its throttling
 * (`mobileSlow4G` in its constants): 562.5 ms of latency for each request, 1,474.56 kbit/s down and 675 up, and
 * a processor four times slower. Only the page is slowed, after the browser has started. `--latency <ms>` gives
 * the latency of a request another value: 562.5 ms is what Lighthouse applies for a link of 150 ms.
 *
 * `--http2` serves over HTTP/2, as a static host does, with a certificate the lab makes for itself and the browser
 * is told to accept. Over HTTP/1.1 a browser asks for six files at a time, so a page of twenty files waits four
 * times the latency for them; over HTTP/2 it asks for all of them at once. The official run is HTTP/1.1.
 *
 * `--app` measures any built app instead: each label is `name=dir`, the output folder of a production build,
 * served at the root of a port of its own as a static host serves it (the file; else the folder's `index.html`;
 * else the root `index.html`), every text file of 1 KB or more as brotli, compressed once. The lab opens
 * `--path`, clicks nothing, and reads the figures when the network has been idle for half a second and the
 * `--ready` selector, when given, is on the page. The browser resolves no host name, so the app reaches nothing
 * off this machine.
 *
 * It refuses to start on a machine that is not idle, and says so at the end when the machine became busy on the
 * way.
 */
import { chromium } from '@playwright/test';
import { createSign, generateKeyPairSync, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createSecureServer } from 'node:http2';
import type { AddressInfo } from 'node:net';
import { cpus } from 'node:os';
import { basename, dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync } from 'node:zlib';
import { defaultChromePath } from './chrome.ts';

const benchDir = dirname(fileURLToPath(import.meta.url));
const buildRoot = join(benchDir, '.build');
const cssRoot = join(benchDir, 'css');

/** What the browser has done when the page is opened */
type Start = 'fresh' | 'running';
const STARTS: Record<Start, string> = {
  fresh: "in a browser just started, as the official run takes it: the figure holds the browser's own first frame",
  running: "in a browser that has drawn a blank page: the figure is the page's own",
};

/** The figures each load reads */
type Metric = 'fp' | 'fcp' | 'lcp';
const METRICS: Record<Metric, string> = {
  fp: 'first paint',
  fcp: 'first contentful paint',
  lcp: 'largest contentful paint (LCP)',
};

/** Lighthouse's applied mobile throttling (`throttling.mobileSlow4G` and `cpuSlowdownMultiplier`) */
const SLOW = { latency: 150 * 3.75, downKbps: 1.6 * 1024 * 0.9, upKbps: 750 * 0.9, cpu: 4 };

/** Ends the run with a message: a wrong argument or a busy machine is no bug to trace */
const fail = (message: string): never => {
  console.error(message);
  process.exit(1);
};

const USAGE = `usage: bun bench/first-paint.ts <baseline> [<label>...] [--samples 50] [--only fresh|running] [--slow] [--latency <ms>] [--http2] [--headed] [--busy-ok]
       bun bench/first-paint.ts --app <name>=<dir> [<name>=<dir>...] [--path /] [--ready <selector>] [the options above]`;
const args = process.argv.slice(2);
const given: string[] = [];
let samples = 50;
let starts = Object.keys(STARTS) as Start[];
let headed = false;
let busyOk = false;
let slow = false;
let latency: number | undefined;
let http2 = false;
let appMode = false;
let path = '/';
let ready: string | undefined;
for (let i = 0; i < args.length; i++) {
  const arg = args[i]!;
  if (arg === '--samples') samples = Number(args[++i]);
  else if (arg === '--only') starts = [args[++i] as Start];
  else if (arg === '--headed') headed = true;
  else if (arg === '--busy-ok') busyOk = true;
  else if (arg === '--slow') slow = true;
  else if (arg === '--latency') latency = Number(args[++i]);
  else if (arg === '--http2') http2 = true;
  else if (arg === '--app') appMode = true;
  else if (arg === '--path') path = args[++i] ?? '';
  else if (arg === '--ready') ready = args[++i];
  else if (arg.startsWith('-')) fail(`unknown option ${arg}\n${USAGE}`);
  else given.push(arg);
}
if (
  given.length < 1 ||
  !Number.isInteger(samples) ||
  samples < 1 ||
  !starts.every((start) => start in STARTS) ||
  !path.startsWith('/') ||
  (!appMode && (path !== '/' || ready !== undefined)) ||
  (latency !== undefined && !(latency >= 0))
) {
  fail(USAGE);
}
if (latency !== undefined && !slow) fail(`--latency is the latency of --slow: give both\n${USAGE}`);
/** The link and processor of this run's page: Lighthouse's, with the latency asked for */
const link = { ...SLOW, latency: latency ?? SLOW.latency };

/** A label: its name, the folder it is served from, and where its page is opened once its server listens */
type Label = { name: string; dir: string; url: string };
const labels: Label[] = given.map((arg) => {
  if (!appMode) {
    if (!existsSync(join(buildRoot, arg, 'index.html'))) {
      fail(
        `no build for the label "${arg}" (bench/.build/${arg}). Build it: bun run bench --label ${arg} --quick --only 01`,
      );
    }
    return { name: arg, dir: join(buildRoot, arg), url: '' };
  }
  const at = arg.indexOf('=');
  const name = at > 0 ? arg.slice(0, at) : basename(arg);
  const dir = resolve(at > 0 ? arg.slice(at + 1) : arg);
  if (!existsSync(join(dir, 'index.html'))) fail(`"${arg}": no index.html in ${dir}`);
  return { name, dir, url: '' };
});
if (new Set(labels.map((label) => label.name)).size !== labels.length) fail('two labels have one name');

/** The share of all processors that was busy over `ms`. */
const busy = async (ms: number): Promise<number> => {
  const read = () => {
    let idle = 0,
      total = 0;
    for (const c of cpus()) {
      idle += c.times.idle;
      total += c.times.user + c.times.nice + c.times.sys + c.times.idle + c.times.irq;
    }
    return { idle, total };
  };
  const a = read();
  await new Promise((done) => setTimeout(done, ms));
  const b = read();
  return b.total === a.total ? 0 : 1 - (b.idle - a.idle) / (b.total - a.total);
};
let busiest = await busy(1000);
if (busiest > 0.1 && !busyOk) {
  fail(
    `the machine is not idle (${(busiest * 100).toFixed(0)}% of its processors are busy): a measurement now is noise`,
  );
}

// ---------------------------------------------------------------------------
// The servers
// ---------------------------------------------------------------------------

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};
/** From this size on a response is compressed, as `server/app.ts` has it */
const COMPRESS_FROM = 1024;
/** What a static host compresses */
const TEXT = new Set(['.html', '.js', '.css', '.json', '.svg', '.txt', '.xml', '.webmanifest']);

/** What a path is answered with: the bytes on the wire, and whether they are brotli */
type Answer = { body: Buffer; compressed: boolean; file: string };

/** The benchmark's server: the stylesheet chain as it is, every other file compressed again for each request */
const benchmarkAnswer = (pathname: string): Answer | undefined => {
  const isCss = pathname.startsWith('/css/');
  const root = isCss ? cssRoot : buildRoot;
  const file = resolve(root, '.' + (isCss ? pathname.slice('/css'.length) : pathname));
  if (!file.startsWith(root + sep) || !existsSync(file) || statSync(file).isDirectory()) return undefined;
  const raw = readFileSync(file);
  // Compressed again for every request: the official server keeps nothing between two
  const compressed = !isCss && raw.length >= COMPRESS_FROM;
  return { body: compressed ? brotliCompressSync(raw) : raw, compressed, file };
};

/** A static host for one app's folder: each file compressed once and kept */
const appAnswer = (root: string): ((pathname: string) => Answer | undefined) => {
  const kept = new Map<string, Answer>();
  const isFile = (file: string) => file.startsWith(root + sep) && existsSync(file) && statSync(file).isFile();
  return (pathname) => {
    const asked = resolve(root, '.' + pathname);
    const file = [asked, join(asked, 'index.html'), join(root, 'index.html')].find(isFile);
    if (!file) return undefined;
    let found = kept.get(file);
    if (!found) {
      const raw = readFileSync(file);
      const compressed = TEXT.has(extname(file)) && raw.length >= COMPRESS_FROM;
      found = { body: compressed ? brotliCompressSync(raw) : raw, compressed, file };
      kept.set(file, found);
    }
    return found;
  };
};

// ---------------------------------------------------------------------------
// A certificate for HTTP/2, which a browser speaks over TLS alone
// ---------------------------------------------------------------------------

/** One DER element: its tag, its length, its content */
const der = (tag: number, ...parts: Buffer[]): Buffer => {
  const body = Buffer.concat(parts);
  const length =
    body.length < 128
      ? [body.length]
      : body.length < 256
        ? [0x81, body.length]
        : [0x82, body.length >> 8, body.length & 255];
  return Buffer.concat([Buffer.from([tag, ...length]), body]);
};

/**
 * A key and a certificate for https://127.0.0.1, signed with the key itself and good for a day. It is made here
 * for each run and kept nowhere, so the lab needs no openssl and leaves no key behind; the browser of a load is
 * told to accept it.
 */
const selfSigned = (): { key: string; cert: string } => {
  const sequence = (...parts: Buffer[]) => der(0x30, ...parts);
  const oid = (...bytes: number[]) => der(0x06, Buffer.from(bytes));
  const time = (date: Date) => der(0x17, Buffer.from(`${date.toISOString().replace(/[-:T]/g, '').slice(2, 14)}Z`));
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const ecdsaWithSha256 = sequence(oid(0x2a, 0x86, 0x48, 0xce, 0x3d, 0x04, 0x03, 0x02));
  const name = sequence(der(0x31, sequence(oid(0x55, 0x04, 0x03), der(0x0c, Buffer.from('127.0.0.1')))));
  const serial = randomBytes(8);
  serial[0] = (serial[0]! & 0x7f) | 0x01; // a positive integer with no leading zero
  const day = 86_400_000;
  // subjectAltName with the address: what a browser checks a certificate against
  const altName = sequence(oid(0x55, 0x1d, 0x11), der(0x04, sequence(der(0x87, Buffer.from([127, 0, 0, 1])))));
  const body = sequence(
    der(0xa0, der(0x02, Buffer.from([2]))), // version 3
    der(0x02, serial),
    ecdsaWithSha256,
    name,
    sequence(time(new Date(Date.now() - day)), time(new Date(Date.now() + day))),
    name,
    publicKey.export({ type: 'spki', format: 'der' }),
    der(0xa3, sequence(altName)),
  );
  const signature = createSign('SHA256').update(body).sign(privateKey);
  const certificate = sequence(body, ecdsaWithSha256, der(0x03, Buffer.from([0]), signature));
  return {
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }) as string,
    cert: `-----BEGIN CERTIFICATE-----\n${certificate
      .toString('base64')
      .match(/.{1,64}/g)!
      .join('\n')}\n-----END CERTIFICATE-----\n`,
  };
};

/** What the lab needs of a server, of a request and of its response, over either protocol */
type Server = { address(): AddressInfo | string | null; close(closed: () => void): unknown };
type Request = { url?: string };
type Response = {
  writeHead(status: number, headers?: Record<string, string | number>): unknown;
  end(body: string | Buffer): unknown;
};

// Node's HTTP/2 server, as Bun runs it. Bun's own (Bun.serve) hung at 10 Mbit/s without a processor slowdown.
const serve = async (answer: (pathname: string) => Answer | undefined, port: number): Promise<Server> => {
  const handle = (req: Request, res: Response): void => {
    const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
    const found = answer(pathname);
    if (!found) {
      res.writeHead(404);
      res.end(`Not found: ${pathname}`);
      return;
    }
    res.writeHead(200, {
      'content-type': MIME[extname(found.file)] ?? 'application/octet-stream',
      'content-length': found.body.length,
      'cache-control': 'public, max-age=0',
      ...(found.compressed ? { 'content-encoding': 'br' } : {}),
      // The official server sends these two with index.html
      ...(!appMode && pathname.endsWith('index.html')
        ? { 'cross-origin-embedder-policy': 'require-corp', 'cross-origin-opener-policy': 'same-origin' }
        : {}),
    });
    res.end(found.body);
  };
  const server = http2 ? createSecureServer({ ...selfSigned(), allowHTTP1: false }, handle) : createServer(handle);
  await new Promise<void>((listening, failed) => {
    server.once('error', failed);
    server.listen(port, '127.0.0.1', listening);
  });
  return server;
};
const originOf = (server: Server) =>
  `${http2 ? 'https' : 'http'}://127.0.0.1:${(server.address() as AddressInfo).port}`;

const servers: Server[] = [];
/** Answers a label's path, for the sizes printed at the start */
const answers = new Map<string, (pathname: string) => Answer | undefined>();
if (appMode) {
  for (const [i, label] of labels.entries()) {
    const answer = appAnswer(label.dir);
    const server = await serve(answer, 8793 + i);
    servers.push(server);
    answers.set(label.name, answer);
    label.url = originOf(server) + path;
  }
} else {
  const server = await serve(benchmarkAnswer, 8792);
  servers.push(server);
  for (const label of labels) {
    answers.set(label.name, (pathname) => benchmarkAnswer(`/${label.name}${pathname}`));
    label.url = `${originOf(server)}/${label.name}/index.html`;
  }
}

// ---------------------------------------------------------------------------
// One cold load
// ---------------------------------------------------------------------------

const executablePath = defaultChromePath();
if (!executablePath) {
  console.warn('No system Chrome found; using the Chromium bundled with Playwright. The official run uses Chrome.');
}
// The official runner's flags (webdriver-ts/src/puppeteerAccess.ts)
const CHROME_ARGS = [
  '--window-size=1280,800',
  '--js-flags=--expose-gc',
  '--no-default-browser-check',
  '--disable-sync',
  '--no-first-run',
  '--ash-no-nudges',
  '--disable-extensions',
  '--disable-features=Translate,PrivacySandboxSettings4,IPH_SidePanelGenericMenuFeature',
  ...(headed ? [] : ['--headless=new']),
  // An app's requests to other hosts fail at once: nothing it loads leaves this machine
  ...(appMode ? ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] : []),
];
/** How long a running browser is left alone after its blank page, in ms, for what it starts at launch to end */
const SETTLE_MS = 300;

type Figures = Record<Metric, number>;

/** The page's figures, in milliseconds from the start of its navigation */
const load = async (label: Label, start: Start): Promise<Figures> => {
  const browser = await chromium.launch({
    headless: false,
    args: CHROME_ARGS,
    ...(executablePath ? { executablePath } : {}),
  });
  try {
    // The lab's own certificate is signed by nobody a browser knows
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, ignoreHTTPSErrors: http2 });
    if (start === 'running') {
      // Two frames of the blank page a new tab opens with: the browser's first frame is behind it
      await page.evaluate(
        () => new Promise<void>((drawn) => requestAnimationFrame(() => requestAnimationFrame(() => drawn()))),
      );
      await page.waitForTimeout(SETTLE_MS);
    }
    if (slow) {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Network.enable');
      await cdp.send('Network.emulateNetworkConditions', {
        offline: false,
        latency: link.latency,
        downloadThroughput: (link.downKbps * 1024) / 8,
        uploadThroughput: (link.upKbps * 1024) / 8,
      });
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: link.cpu });
    }
    await page.goto(label.url, { waitUntil: 'networkidle', timeout: 120_000 });
    if (appMode) {
      if (ready) await page.waitForSelector(ready, { timeout: 60_000 });
      await page.waitForTimeout(500);
    } else {
      await page.click('#run');
      await page.waitForFunction(
        () => document.querySelector('tbody>tr:nth-of-type(1)>td:nth-of-type(1)')?.textContent?.trim() === '1',
      );
    }
    // LCP is not in the timeline: an observer gets the entries already made, the last being the largest. The
    // browser makes none after an input, so the click above leaves the figure as the page had it.
    const figures = await page.evaluate(
      () =>
        new Promise<Partial<Record<'fp' | 'fcp' | 'lcp', number>>>((done) => {
          const paint = (name: string) => performance.getEntriesByName(name, 'paint')[0]?.startTime;
          let lcp: number | undefined;
          const observer = new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) lcp = entry.startTime;
          });
          observer.observe({ type: 'largest-contentful-paint', buffered: true });
          setTimeout(() => {
            observer.disconnect();
            done({ fp: paint('first-paint'), fcp: paint('first-contentful-paint'), lcp });
          }, 100);
        }),
    );
    for (const metric of Object.keys(METRICS) as Metric[]) {
      if (figures[metric] === undefined) throw new Error(`${label.name}: the page has no ${METRICS[metric]}`);
    }
    return figures as Figures;
  } finally {
    await browser.close();
  }
};

// ---------------------------------------------------------------------------
// The samples
// ---------------------------------------------------------------------------

/** What each label's page is made of, as it goes over the wire */
const served = (label: Label): string => {
  const files = readdirSync(label.dir)
    .filter((name) => name === 'index.html' || name.endsWith('.js') || (appMode && name.endsWith('.css')))
    .sort();
  let raw = 0,
    sent = 0;
  const each = files.map((name) => {
    const size = statSync(join(label.dir, name)).size;
    const answer = answers.get(label.name)!(`/${name}`)!;
    raw += size;
    sent += answer.body.length;
    return `${name} ${size} B${answer.compressed ? `, ${answer.body.length} B as brotli` : ', as it is'}`;
  });
  return `${each.join('; ')}${appMode ? `. In all ${raw} B, ${sent} B sent` : ''}`;
};
console.log(
  `cold loads on ${appMode ? `ports from 8793, ${path}` : originOf(servers[0]!)}${http2 ? ' over HTTP/2' : ''}: ${samples} of each label${starts.length > 1 ? ' each way' : ''}, in turn`,
);
if (slow) {
  console.log(
    `slowed as Lighthouse's mobile run: ${link.latency} ms a request, ${link.downKbps} kbit/s down, ${link.upKbps} up, the processor ${link.cpu}x`,
  );
}
for (const label of labels) console.log(`  ${label.name}: ${served(label)}`);

/** times[start][metric][label] = one figure per round */
const times = Object.fromEntries(
  starts.map((start) => [
    start,
    Object.fromEntries(
      (Object.keys(METRICS) as Metric[]).map((metric) => [
        metric,
        Object.fromEntries(labels.map((label) => [label.name, [] as number[]])),
      ]),
    ),
  ]),
) as Record<Start, Record<Metric, Record<string, number[]>>>;
for (let round = 0; round < samples; round++) {
  const order = labels.map((_, i) => labels[(i + round) % labels.length]!);
  for (const start of round % 2 ? [...starts].reverse() : starts) {
    for (const label of order) {
      const figures = await load(label, start);
      for (const metric of Object.keys(METRICS) as Metric[]) times[start][metric][label.name]!.push(figures[metric]);
    }
  }
  if ((round + 1) % 10 === 0 || round + 1 === samples) {
    busiest = Math.max(busiest, await busy(500));
    process.stdout.write(`round ${round + 1}/${samples}\n`);
  }
}
for (const server of servers) await new Promise<void>((closed) => server.close(() => closed()));
busiest = Math.max(busiest, await busy(500));

// ---------------------------------------------------------------------------
// The figures
// ---------------------------------------------------------------------------

const sorted = (xs: number[]): number[] => [...xs].sort((a, b) => a - b);
const median = (xs: number[]): number => {
  const s = sorted(xs);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;

/** 95% bootstrap interval of the median */
const interval = (xs: number[]): [number, number] => {
  let seed = 4242;
  const rand = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const medians: number[] = [];
  for (let i = 0; i < 4000; i++) medians.push(median(xs.map(() => xs[Math.floor(rand() * xs.length)]!)));
  const s = sorted(medians);
  return [s[100]!, s[3899]!];
};

const [base, ...others] = labels.map((label) => label.name) as [string, ...string[]];
const fixed = (value: number): string => value.toFixed(1);
const signed = (value: number): string => (value > 0 ? '+' : '') + fixed(value);
for (const start of starts) {
  console.log(`\n${STARTS[start]}`);
  for (const metric of Object.keys(METRICS) as Metric[]) {
    console.log(
      `${METRICS[metric]}, ms from the start of the navigation: median of ${samples} loads, with its 95% interval`,
    );
    for (const label of labels) {
      const xs = times[start][metric][label.name]!;
      const [lo, hi] = interval(xs);
      const s = sorted(xs);
      console.log(
        `  ${label.name.padEnd(16)} ${fixed(median(xs)).padStart(7)} [${fixed(lo)}, ${fixed(hi)}]   mean ${fixed(mean(xs))}, ${fixed(s[0]!)} to ${fixed(s[s.length - 1]!)}`,
      );
    }
    if (others.length === 0) continue;
    console.log(`against ${base}, load against load of the same round: median difference in ms, with its 95% interval`);
    for (const label of others) {
      const differences = times[start][metric][label]!.map((value, i) => value - times[start][metric][base]![i]!);
      const [lo, hi] = interval(differences);
      const verdict = lo > 0 ? 'LATER' : hi < 0 ? 'earlier' : 'same';
      console.log(
        `  ${label.padEnd(16)} ${signed(median(differences)).padStart(7)} [${signed(lo)}, ${signed(hi)}]   ${verdict}`,
      );
    }
  }
}

const resultsDir = join(benchDir, 'results', 'first-paint');
mkdirSync(resultsDir, { recursive: true });
const where = appMode && path !== '/' ? `_${path.replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '')}` : '';
const resultsName = `${labels.map((label) => label.name).join('_')}${where}${slow ? '_slow' : ''}${http2 ? '_http2' : ''}.json`;
writeFileSync(
  join(resultsDir, resultsName),
  JSON.stringify(
    {
      measuredAt: new Date().toISOString(),
      samples,
      busiest,
      slow: slow ? link : false,
      protocol: http2 ? 'h2' : 'http/1.1',
      ...(appMode ? { path, ready, dirs: Object.fromEntries(labels.map((label) => [label.name, label.dir])) } : {}),
      labels: labels.map((label) => label.name),
      times,
    },
    null,
    2,
  ) + '\n',
);
console.log(`\nEvery sample is in bench/results/first-paint/${resultsName}`);
if (busiest > 0.1) {
  console.log(
    `\nNOT IDLE: ${(busiest * 100).toFixed(0)}% of the processors were busy at one point. Do not use these figures.`,
  );
}
