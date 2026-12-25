/**
 * Thane performance benchmark runner.
 *
 *   bun bench/run.ts --label <name> [options]
 *
 * Builds the benchmark app from the current working tree, serves it locally, drives the
 * js-framework-benchmark operations in Chrome, and records the same trace-derived metrics
 * the official runner reports. See README.md in this folder for the workflow and how to
 * read the results.
 */

import { chromium, type Browser, type Page } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  benchmarkById,
  benchmarks,
  nestedBenchmarks,
  type Benchmark,
  type CpuBenchmark,
  type MemBenchmark,
} from './benchmarks.ts';
import { defaultChromePath } from './chrome.ts';
import { loadLabel, renderComparison, SHORT_OPERATION_MS, type ResultFile, type Summary } from './compare.ts';
import { stats } from './stats.ts';
import { analyseTrace, type CpuResult, type TraceEvent } from './trace.ts';
import { startServer } from './server.ts';

const benchDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(benchDir, '..');
const buildRoot = join(benchDir, '.build');
const resultsRoot = join(benchDir, 'results');
const tracesRoot = join(benchDir, 'traces');
const cssRoot = join(benchDir, 'css');

const DEFAULT_ITERATIONS = 15; // the official runner's NUM_ITERATIONS_FOR_BENCHMARK_CPU
const QUICK_ITERATIONS = 5;
const TRACE_CATEGORIES = ['blink.user_timing', 'devtools.timeline', 'disabled-by-default-devtools.timeline'];
const CHROME_ARGS = ['--window-size=1000,800', '--js-flags=--expose-gc', '--enable-benchmarking'];
const LABEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** The apps a label can hold: the js-framework-benchmark app, and the nested-directive scenario. */
const APPS = {
  standard: { dir: 'bench/app', benchmarks },
  nested: { dir: 'bench/app-nested', benchmarks: nestedBenchmarks },
} satisfies Record<string, { dir: string; benchmarks: Benchmark[] }>;
type AppName = keyof typeof APPS;
const isAppName = (s: string): s is AppName => Object.hasOwn(APPS, s);

interface Options {
  label: string;
  /** Existing labels re-measured round-robin with this one; each iteration starts one label later. */
  interleave: string[];
  app: AppName;
  only: string[];
  iterations: number;
  /** Whether benchmarks add their extra iterations (select row runs 25 times officially). */
  extraIterations: boolean;
  memIterations: number;
  build: boolean;
  /** Build and stop: another computer measures (remote.ts) */
  buildOnly: boolean;
  port: number;
  chrome: string | undefined;
  headless: boolean;
}

interface BuildInfo {
  label: string;
  commit: string;
  dirty: boolean;
  builtAt: string;
  /** Which app the build holds; builds from before `--app` existed hold the standard app. */
  app?: AppName;
}

const USAGE = `Usage: bun bench/run.ts --label <name> [options]

  --label <name>        Name for this build and its results (default: current)
  --interleave <a,b,..> Also re-measure existing builds, round-robin per iteration with this one
  --app <name>          standard (default: the js-framework-benchmark app) or nested
  --only <ids>          Comma-separated benchmark ids or substrings, e.g. 04,swap,memory
  --iterations <n>      Iterations per CPU benchmark (default ${DEFAULT_ITERATIONS}; select row adds 10)
  --quick               ${QUICK_ITERATIONS} iterations, for a fast signal while iterating
  --no-build            Reuse bench/.build/<label> instead of rebuilding from the working tree
  --build-only          Build bench/.build/<label> and stop, for a computer that measures (bench/remote.ts)
  --chrome <path>       Chrome executable (default: system Chrome, else Playwright's Chromium)
  --headed              Show the browser window
  --port <n>            Port for the local server (default 8787)
  -h, --help            Show this help
`;

function parseArgs(argv: string[]): Options {
  const options: Options = {
    label: 'current',
    interleave: [],
    app: 'standard',
    only: [],
    iterations: DEFAULT_ITERATIONS,
    extraIterations: true,
    memIterations: 1,
    build: true,
    buildOnly: false,
    port: 8787,
    chrome: undefined,
    headless: true,
  };
  const value = (i: number, flag: string): string => {
    const v = argv[i];
    if (v === undefined || v.startsWith('-')) throw new Error(`${flag} needs a value`);
    return v;
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    switch (arg) {
      case '--label':
        options.label = value(++i, arg);
        break;
      case '--interleave':
        options.interleave = value(++i, arg)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        break;
      case '--app': {
        const app = value(++i, arg);
        if (!isAppName(app)) throw new Error(`--app must be one of: ${Object.keys(APPS).join(', ')}`);
        options.app = app;
        break;
      }
      case '--only':
        options.only = value(++i, arg)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        break;
      case '--iterations':
        options.iterations = Number(value(++i, arg));
        if (!Number.isInteger(options.iterations) || options.iterations < 1)
          throw new Error('--iterations must be >= 1');
        break;
      case '--quick':
        options.iterations = QUICK_ITERATIONS;
        options.extraIterations = false;
        break;
      case '--no-build':
        options.build = false;
        break;
      case '--build-only':
        options.buildOnly = true;
        break;
      case '--chrome':
        options.chrome = value(++i, arg);
        break;
      case '--headed':
        options.headless = false;
        break;
      case '--port':
        options.port = Number(value(++i, arg));
        break;
      case '-h':
      case '--help':
        console.log(USAGE);
        process.exit(0);
      default:
        throw new Error(`Unknown option ${arg}\n\n${USAGE}`);
    }
  }
  for (const label of [options.label, ...options.interleave]) {
    if (!LABEL_PATTERN.test(label)) {
      throw new Error(`Label "${label}" may only contain letters, digits, ".", "_" and "-"`);
    }
  }
  if (options.interleave.includes(options.label)) throw new Error('--interleave must name a different label');
  if (new Set(options.interleave).size !== options.interleave.length) {
    throw new Error('--interleave names a label twice');
  }
  return options;
}

// ---------------------------------------------------------------------------
// Building
// ---------------------------------------------------------------------------

/**
 * Runs the Bun that runs this script, so the harness builds and measures with one Bun. The
 * framework is compiled with tsc directly (`bun run build` is `tsc -p tsconfig.build.json`),
 * which does not depend on the node_modules/.bin shims.
 */
function bun(args: string[], cwd: string): void {
  const result = spawnSync(process.execPath, args, { cwd, stdio: 'inherit' });
  if (result.status !== 0) throw new Error(`"bun ${args.join(' ')}" failed with exit code ${result.status}`);
}

function git(args: string[]): string {
  const result = spawnSync('git', args, { cwd: repoRoot, encoding: 'utf8', shell: process.platform === 'win32' });
  return result.status === 0 ? result.stdout.trim() : '';
}

function buildInfoPath(label: string): string {
  return join(buildRoot, label, 'build-info.json');
}

function readBuildInfo(label: string, app: AppName): BuildInfo {
  const path = buildInfoPath(label);
  if (!existsSync(path)) {
    throw new Error(
      `No build for label "${label}" at ${join(buildRoot, label)}. Run without --no-build, or build it first.`,
    );
  }
  const info = JSON.parse(readFileSync(path, 'utf8')) as BuildInfo;
  const held = info.app ?? 'standard';
  if (held !== app) {
    throw new Error(
      `Label "${label}" holds the ${held} app, not the ${app} app. Pass --app ${held}, or pick another label.`,
    );
  }
  return info;
}

function buildVariant(label: string, app: AppName): BuildInfo {
  console.log('\n▶ Compiling the framework (bun run build)');
  bun(['./node_modules/typescript/bin/tsc', '-p', 'tsconfig.build.json'], repoRoot);

  const appDir = APPS[app].dir;
  console.log(`\n▶ Building the ${app} benchmark app (${appDir}) into bench/.build/${label}`);
  bun(
    [
      './dist/compiler/cli/thane.js',
      'build',
      '--prod',
      '--entry',
      `./${appDir}/main.ts`,
      '--out',
      `./bench/.build/${label}`,
      '--html',
      `./${appDir}/index.html`,
      '--base',
      `/${label}/`,
    ],
    repoRoot,
  );

  const info: BuildInfo = {
    label,
    commit: git(['rev-parse', '--short', 'HEAD']) || 'unknown',
    dirty: git(['status', '--porcelain']).length > 0,
    builtAt: new Date().toISOString(),
    app,
  };
  writeFileSync(buildInfoPath(label), JSON.stringify(info, null, 2));
  return info;
}

// ---------------------------------------------------------------------------
// Measuring
// ---------------------------------------------------------------------------

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function launchBrowser(options: Options): Promise<Browser> {
  const executablePath = options.chrome ?? defaultChromePath();
  if (options.chrome && !existsSync(options.chrome)) throw new Error(`Chrome not found at ${options.chrome}`);
  if (!executablePath) {
    console.warn(
      '⚠ No system Chrome found; using the Chromium bundled with Playwright. Only compare against runs on the same browser.',
    );
  }
  const args = [...CHROME_ARGS];
  if (options.headless) args.push('--headless=new');
  // Same launch shape as the official runner: real Chrome with the new headless mode as a flag.
  try {
    return await chromium.launch({ args, headless: false, ...(executablePath ? { executablePath } : {}) });
  } catch (err) {
    // Seen with Bun 1.3.4 on Windows: Chrome starts, but the DevTools pipe never answers.
    const bunVersion = process.versions['bun'] ?? '';
    if (process.platform === 'win32' && bunVersion.startsWith('1.3.')) {
      throw new Error(
        `${err instanceof Error ? err.message : String(err)}\n\nBun ${bunVersion} on Windows cannot drive Chrome through Playwright's pipe. ` +
          'Run the harness with Bun 1.4 or later (put it first on PATH, e.g. ~/.bun/bin).',
      );
    }
    throw err;
  }
}

async function forceGc(page: Page): Promise<void> {
  await page.evaluate("window.gc({type:'major',execution:'sync',flavor:'last-resort'})");
}

async function withPage<T>(browser: Browser, benchmarkId: string, fn: (page: Page) => Promise<T>): Promise<T> {
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  try {
    const result = await fn(page);
    if (errors.length > 0) throw new Error(`page errors during ${benchmarkId}: ${errors.join('; ')}`);
    return result;
  } finally {
    await page.close();
  }
}

async function runCpuIteration(
  browser: Browser,
  bench: CpuBenchmark,
  url: string,
  traceFile: string,
): Promise<CpuResult> {
  await withPage(browser, bench.id, async (page) => {
    const cdp = await page.context().newCDPSession(page);
    await page.goto(url, { waitUntil: 'networkidle' });
    await bench.init(page);
    await forceGc(page);
    if (bench.throttle) await cdp.send('Emulation.setCPUThrottlingRate', { rate: bench.throttle });
    await browser.startTracing(page, { path: traceFile, screenshots: false, categories: TRACE_CATEGORIES });
    await bench.run(page);
    await sleep(40);
    await browser.stopTracing();
    if (bench.throttle) await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  });
  const trace = JSON.parse(readFileSync(traceFile, 'utf8')) as { traceEvents: TraceEvent[] };
  return analyseTrace(trace.traceEvents);
}

async function runMemIteration(browser: Browser, bench: MemBenchmark, url: string): Promise<number> {
  return withPage(browser, bench.id, async (page) => {
    await page.goto(url, { waitUntil: 'networkidle' });
    await bench.init(page);
    await bench.run(page);
    await forceGc(page);
    await sleep(40);
    const result = (await page.evaluate('performance.measureUserAgentSpecificMemory()')) as { bytes: number };
    return result.bytes / 1024 / 1024;
  });
}

type Samples = Map<string, CpuResult[] | number[]>;

const fmt = (n: number) => n.toFixed(2).padStart(7);

/**
 * An operation's three times. Total time ends at the frame that shows the result, so under about 60 ms it can
 * move by a whole frame with no change in the work: a short operation has its script time first, the figure to
 * read.
 */
const times = (short: boolean, total: number, script: number, paint: number): string =>
  short
    ? `script ${fmt(script)}  total ${fmt(total)}  paint ${fmt(paint)}`
    : `total ${fmt(total)}  script ${fmt(script)}  paint ${fmt(paint)}`;

function medianOf(values: number[]): number {
  return stats(values).median;
}

function printMedians(label: string, bench: Benchmark, samples: CpuResult[] | number[], short: boolean): void {
  if (bench.type === 'cpu') {
    const cpu = samples as CpuResult[];
    const of = (pick: (r: CpuResult) => number): number => medianOf(cpu.map(pick));
    console.log(
      `  ${bench.id.padEnd(24)} ${label.padEnd(14)} median of ${cpu.length}:  ${times(
        short,
        of((r) => r.total),
        of((r) => r.script),
        of((r) => r.paint),
      )}`,
    );
  } else {
    const mem = samples as number[];
    console.log(
      `  ${bench.id.padEnd(24)} ${label.padEnd(14)} median of ${mem.length}:  memory ${fmt(medianOf(mem))} MB`,
    );
  }
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

function writeResults(label: string, info: BuildInfo, browser: string, samples: Samples): void {
  const dir = join(resultsRoot, label);
  mkdirSync(dir, { recursive: true });
  const summaryPath = join(dir, 'summary.json');
  const now = new Date().toISOString();

  // Merge into an existing summary so `--only` can refresh a subset of benchmarks.
  const previous = existsSync(summaryPath) ? (JSON.parse(readFileSync(summaryPath, 'utf8')) as Summary) : undefined;
  const summary: Summary = {
    label,
    commit: info.commit,
    dirty: info.dirty,
    builtAt: info.builtAt,
    browser,
    app: info.app ?? 'standard',
    updatedAt: now,
    benchmarks: previous?.commit === info.commit && previous.builtAt === info.builtAt ? previous.benchmarks : {},
  };

  for (const [id, values] of samples) {
    const bench = benchmarkById.get(id)!;
    const file: ResultFile = {
      label,
      benchmark: id,
      type: bench.type,
      iterations: values.length,
      commit: info.commit,
      dirty: info.dirty,
      browser,
      measuredAt: now,
      values: {},
    };
    if (bench.type === 'cpu') {
      const cpu = values as CpuResult[];
      file.values = {
        total: stats(cpu.map((r) => round(r.total))),
        script: stats(cpu.map((r) => round(r.script))),
        paint: stats(cpu.map((r) => round(r.paint))),
      };
    } else {
      file.values = { memory: stats((values as number[]).map(round)) };
    }
    const medians = Object.fromEntries(Object.entries(file.values).map(([k, v]) => [k, v.median]));
    summary.benchmarks[id] = { type: bench.type, iterations: values.length, medians, measuredAt: now };
    writeFileSync(join(dir, `${id}.json`), JSON.stringify(file, null, 2));
  }

  writeFileSync(summaryPath, JSON.stringify(summary, null, 2));
  console.log(`\nResults written to bench/results/${label}/`);
}

const round = (n: number) => Number(n.toFixed(3));

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));

  const appBenchmarks = APPS[options.app].benchmarks;
  const selected = appBenchmarks.filter((b) => options.only.length === 0 || options.only.some((s) => b.id.includes(s)));
  if (selected.length === 0) {
    throw new Error(
      `--only ${options.only.join(',')} matched no benchmarks. Available: ${appBenchmarks.map((b) => b.id).join(', ')}`,
    );
  }

  const builds = new Map<string, BuildInfo>();
  for (const label of options.interleave) readBuildInfo(label, options.app); // fail before building
  builds.set(
    options.label,
    options.build ? buildVariant(options.label, options.app) : readBuildInfo(options.label, options.app),
  );
  for (const label of options.interleave) builds.set(label, readBuildInfo(label, options.app));
  if (options.buildOnly) return;
  const labels = [...builds.keys()];

  const server = await startServer({ buildRoot, cssRoot, port: options.port });
  const browser = await launchBrowser(options);
  const browserName = `Chrome ${browser.version()}`;
  const shutdown = async () => {
    await browser.close().catch(() => undefined);
    await server.close().catch(() => undefined);
  };
  process.once('SIGINT', () => {
    void shutdown().then(() => process.exit(130));
  });

  const labelList = labels.length > 1 ? `${labels.slice(0, -1).join(', ')} and ${labels.at(-1)}` : labels[0];
  const appNote = options.app === 'standard' ? '' : ` (${options.app} app)`;
  console.log(`\n▶ Measuring ${labelList}${appNote} with ${browserName} on http://127.0.0.1:${server.port}/`);
  const extras = options.extraIterations ? ', select row +10' : '';
  console.log(
    `  ${selected.length} benchmarks, ${options.iterations} iterations each${extras}, memory ${options.memIterations}\n`,
  );

  const samples = new Map<string, Samples>(labels.map((l) => [l, new Map()]));
  const collect = <T extends CpuResult | number>(label: string, id: string, value: T) => {
    const collected = samples.get(label)!;
    let list = collected.get(id);
    if (!list) {
      list = [];
      collected.set(id, list);
    }
    (list as T[]).push(value);
  };
  try {
    for (const bench of selected) {
      const iterations =
        bench.type === 'cpu'
          ? options.iterations + (options.extraIterations ? bench.extraIterations : 0)
          : options.memIterations;
      // Whether the operation is a short one, from its first measurement: every line of it has one order
      let short: boolean | undefined;
      for (let i = 0; i < iterations; i++) {
        // Each iteration starts one label later. A state of the browser that comes back every few pages (partial
        // update runs 1.5 times slower on every third page) would keep to one label of three for the whole session.
        for (let turn = 0; turn < labels.length; turn++) {
          const label = labels[(i + turn) % labels.length]!;
          const url = `http://127.0.0.1:${server.port}/${label}/index.html`;
          const progress = `  ${bench.id.padEnd(24)} ${label.padEnd(14)} ${String(i + 1).padStart(2)}/${iterations}`;
          if (bench.type === 'cpu') {
            const traceDir = join(tracesRoot, label);
            mkdirSync(traceDir, { recursive: true });
            const r = await runCpuIteration(browser, bench, url, join(traceDir, `${bench.id}_${i}.json`));
            collect(label, bench.id, r);
            short ??= r.total < SHORT_OPERATION_MS;
            console.log(`${progress}  ${times(short, r.total, r.script, r.paint)}`);
          } else {
            const mb = await runMemIteration(browser, bench, url);
            collect(label, bench.id, mb);
            console.log(`${progress}  memory ${fmt(mb)} MB`);
          }
        }
      }
      for (const label of labels) printMedians(label, bench, samples.get(label)!.get(bench.id)!, short ?? false);
      console.log('');
    }
  } finally {
    await shutdown();
  }

  for (const label of labels) writeResults(label, builds.get(label)!, browserName, samples.get(label)!);

  if (options.interleave.length > 0) {
    // The first interleaved label is the baseline, then the rest in the order given, this one last
    console.log('');
    console.log(renderComparison([...options.interleave, options.label].map(loadLabel)));
  } else {
    console.log(`Compare against another label with: bun run bench:compare <baseline> ${options.label}`);
  }
}

main().catch((err: unknown) => {
  console.error(`\n✖ ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
