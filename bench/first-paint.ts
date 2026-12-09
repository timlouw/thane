/**
 * First-paint lab: when the benchmark page first paints on a cold load, served the way the official
 * js-framework-benchmark server serves a framework.
 *
 *   bun bench/first-paint.ts <baseline> [<label>...] [--samples 50] [--only fresh|running] [--headed] [--busy-ok]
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
 * Each sample has a browser of its own, so every cache is cold, and the lab takes the figure two ways:
 *
 * - `fresh`: the load is the first thing a browser just started does, as in the official run. The figure then
 *   holds the browser's own first frame. On a Windows desktop that is most of it: the page has loaded after
 *   25 ms and its first paint comes after 240 to 300 ms, in two clusters 50 ms apart that the page has no part in.
 * - `running`: the browser has drawn a blank page before the load. The figure is the page's own, about 45 ms on
 *   the same desktop, and it is the one that shows what a change to the page did.
 *
 * It refuses to start on a machine that is not idle, and says so at the end when the machine became busy on the
 * way.
 */
import { chromium } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { cpus } from 'node:os';
import { dirname, extname, join, resolve, sep } from 'node:path';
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

/** Ends the run with a message: a wrong argument or a busy machine is no bug to trace */
const fail = (message: string): never => {
  console.error(message);
  process.exit(1);
};

const USAGE =
  'usage: bun bench/first-paint.ts <baseline> [<label>...] [--samples 50] [--only fresh|running] [--headed] [--busy-ok]';
const args = process.argv.slice(2);
const labels: string[] = [];
let samples = 50;
let starts = Object.keys(STARTS) as Start[];
let headed = false;
let busyOk = false;
for (let i = 0; i < args.length; i++) {
  const arg = args[i]!;
  if (arg === '--samples') samples = Number(args[++i]);
  else if (arg === '--only') starts = [args[++i] as Start];
  else if (arg === '--headed') headed = true;
  else if (arg === '--busy-ok') busyOk = true;
  else if (arg.startsWith('-')) fail(`unknown option ${arg}\n${USAGE}`);
  else labels.push(arg);
}
if (labels.length < 1 || !Number.isInteger(samples) || samples < 1 || !starts.every((start) => start in STARTS)) {
  fail(USAGE);
}
for (const label of labels) {
  if (!existsSync(join(buildRoot, label, 'index.html'))) {
    fail(
      `no build for the label "${label}" (bench/.build/${label}). Build it: bun run bench --label ${label} --quick --only 01`,
    );
  }
}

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
// The server, as the official one answers a framework's files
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

/** What a path is answered with: the bytes on the wire, and whether they are brotli */
const answer = (pathname: string): { body: Buffer; compressed: boolean; file: string } | undefined => {
  const isCss = pathname.startsWith('/css/');
  const root = isCss ? cssRoot : buildRoot;
  const file = resolve(root, '.' + (isCss ? pathname.slice('/css'.length) : pathname));
  if (!file.startsWith(root + sep) || !existsSync(file) || statSync(file).isDirectory()) return undefined;
  const raw = readFileSync(file);
  // Compressed again for every request: the official server keeps nothing between two
  const compressed = !isCss && raw.length >= COMPRESS_FROM;
  return { body: compressed ? brotliCompressSync(raw) : raw, compressed, file };
};

const server = createServer((req, res) => {
  const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
  const found = answer(pathname);
  if (!found) {
    res.writeHead(404).end(`Not found: ${pathname}`);
    return;
  }
  res.writeHead(200, {
    'content-type': MIME[extname(found.file)] ?? 'application/octet-stream',
    'content-length': found.body.length,
    'cache-control': 'public, max-age=0',
    ...(found.compressed ? { 'content-encoding': 'br' } : {}),
    // The official server sends these two with index.html
    ...(pathname.endsWith('index.html')
      ? { 'cross-origin-embedder-policy': 'require-corp', 'cross-origin-opener-policy': 'same-origin' }
      : {}),
  });
  res.end(found.body);
});
await new Promise<void>((listening, failed) => {
  server.once('error', failed);
  server.listen(8792, '127.0.0.1', listening);
});
const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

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
];
/** How long a running browser is left alone after its blank page, in ms, for what it starts at launch to end */
const SETTLE_MS = 300;

/** The page's first paint, in milliseconds from the start of its navigation */
const firstPaint = async (label: string, start: Start): Promise<number> => {
  const browser = await chromium.launch({
    headless: false,
    args: CHROME_ARGS,
    ...(executablePath ? { executablePath } : {}),
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    if (start === 'running') {
      // Two frames of the blank page a new tab opens with: the browser's first frame is behind it
      await page.evaluate(
        () => new Promise<void>((drawn) => requestAnimationFrame(() => requestAnimationFrame(() => drawn()))),
      );
      await page.waitForTimeout(SETTLE_MS);
    }
    await page.goto(`${origin}/${label}/index.html`, { waitUntil: 'networkidle' });
    await page.click('#run');
    await page.waitForFunction(
      () => document.querySelector('tbody>tr:nth-of-type(1)>td:nth-of-type(1)')?.textContent?.trim() === '1',
    );
    const paints = await page.evaluate(() =>
      performance.getEntriesByType('paint').map((entry) => ({ name: entry.name, at: entry.startTime })),
    );
    const first = paints.find((entry) => entry.name === 'first-paint');
    if (!first) throw new Error(`${label}: the page has no first-paint entry`);
    return first.at;
  } finally {
    await browser.close();
  }
};

// ---------------------------------------------------------------------------
// The samples
// ---------------------------------------------------------------------------

/** What each label's page is made of, as it goes over the wire */
const served = (label: string): string => {
  const dir = join(buildRoot, label);
  return readdirSync(dir)
    .filter((name) => name === 'index.html' || name.endsWith('.js'))
    .sort()
    .map((name) => {
      const raw = statSync(join(dir, name)).size;
      const sent = answer(`/${label}/${name}`)!;
      return `${name} ${raw} B${sent.compressed ? `, ${sent.body.length} B as brotli` : ', as it is'}`;
    })
    .join('; ');
};
console.log(
  `first paint, cold loads on ${origin}: ${samples} of each label${starts.length > 1 ? ' each way' : ''}, in turn`,
);
for (const label of labels) console.log(`  ${label}: ${served(label)}`);

/** times[start][label] = one first paint per round */
const times = Object.fromEntries(
  starts.map((start) => [start, Object.fromEntries(labels.map((label) => [label, [] as number[]]))]),
) as Record<Start, Record<string, number[]>>;
for (let round = 0; round < samples; round++) {
  const order = labels.map((_, i) => labels[(i + round) % labels.length]!);
  for (const start of round % 2 ? [...starts].reverse() : starts) {
    for (const label of order) times[start][label]!.push(await firstPaint(label, start));
  }
  if ((round + 1) % 10 === 0 || round + 1 === samples) {
    busiest = Math.max(busiest, await busy(500));
    process.stdout.write(`round ${round + 1}/${samples}\n`);
  }
}
await new Promise<void>((closed) => server.close(() => closed()));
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

const [base, ...others] = labels as [string, ...string[]];
const fixed = (value: number): string => value.toFixed(1);
const signed = (value: number): string => (value > 0 ? '+' : '') + fixed(value);
for (const start of starts) {
  console.log(`\n${STARTS[start]}`);
  console.log(`ms from the start of the navigation: median of ${samples} loads, with its 95% interval`);
  for (const label of labels) {
    const xs = times[start][label]!;
    const [lo, hi] = interval(xs);
    const s = sorted(xs);
    console.log(
      `  ${label.padEnd(16)} ${fixed(median(xs)).padStart(6)} [${fixed(lo)}, ${fixed(hi)}]   mean ${fixed(mean(xs))}, ${fixed(s[0]!)} to ${fixed(s[s.length - 1]!)}`,
    );
  }
  if (others.length === 0) continue;
  console.log(`against ${base}, load against load of the same round: median difference in ms, with its 95% interval`);
  for (const label of others) {
    const differences = times[start][label]!.map((value, i) => value - times[start][base]![i]!);
    const [lo, hi] = interval(differences);
    const verdict = lo > 0 ? 'LATER' : hi < 0 ? 'earlier' : 'same';
    console.log(
      `  ${label.padEnd(16)} ${signed(median(differences)).padStart(6)} [${signed(lo)}, ${signed(hi)}]   ${verdict}`,
    );
  }
}

const resultsDir = join(benchDir, 'results', 'first-paint');
mkdirSync(resultsDir, { recursive: true });
writeFileSync(
  join(resultsDir, `${labels.join('_')}.json`),
  JSON.stringify({ measuredAt: new Date().toISOString(), samples, busiest, labels, times }, null, 2) + '\n',
);
console.log(`\nEvery sample is in bench/results/first-paint/${labels.join('_')}.json`);
if (busiest > 0.1) {
  console.log(
    `\nNOT IDLE: ${(busiest * 100).toFixed(0)}% of the processors were busy at one point. Do not use these figures.`,
  );
}
