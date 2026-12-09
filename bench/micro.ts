/**
 * Script-only microbenchmark. Each operation is a synchronous click() timed with performance.now(), so style,
 * layout and paint are excluded: this resolves differences the trace-based harness cannot.
 *
 *   bun bench/micro.ts <baseline> <label> [<label>...] [--rounds 20] [--busy-ok]
 *
 * The operations that take microseconds (update, select, swap, remove) are timed once V8 has finished optimising
 * them, and select, swap and remove ten clicks at a time. Clicked cold, such an operation runs unoptimised for a
 * few clicks, then one click starts a compile, then the faster code arrives, twice over (V8 has two optimising
 * compilers, and the second arrives after about 1,400 clicks). At which click that happens differs between two
 * builds that cost the same afterwards, and forty cold samples read it as a difference in cost. What an operation
 * costs on its first clicks is the harness's to measure (`run.ts`).
 *
 * It refuses to start on a machine that is not idle, and says so at the end when the machine became busy on the
 * way: figures taken next to a build are noise.
 *
 * A round loads every label once, in an order that rotates. The unit of comparison is the page: each page gives
 * one figure per operation (the mean of its middle 80% of samples), each round one ratio per label against the
 * baseline's page of that round, and the verdict comes from the spread of those ratios across rounds. Samples of
 * one page share its JIT and heap state, so they are not independent; pooling them calls noise significant.
 */
import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
import { cpus } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultChromePath } from './chrome.ts';
import { startServer } from './server.ts';

const benchDir = dirname(fileURLToPath(import.meta.url));

/** Ends the run with a message: a wrong argument or a busy machine is no bug to trace */
const fail = (message: string): never => {
  console.error(message);
  process.exit(1);
};

const args = process.argv.slice(2);
const roundsAt = args.indexOf('--rounds');
const rounds = roundsAt >= 0 ? Number(args[roundsAt + 1]) : 20;
const labels = args.filter((a, i) => !a.startsWith('--') && (roundsAt < 0 || i !== roundsAt + 1));
if (labels.length < 2 || !Number.isInteger(rounds) || rounds < 1) {
  fail('usage: bun bench/micro.ts <baseline> <label> [<label>...] [--rounds 20] [--busy-ok]');
}
for (const label of labels) {
  if (!existsSync(join(benchDir, '.build', label, 'index.html'))) {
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
if (busiest > 0.1 && !args.includes('--busy-ok')) {
  fail(
    `the machine is not idle (${(busiest * 100).toFixed(0)}% of its processors are busy): a measurement now is noise`,
  );
}

const server = await startServer({ buildRoot: join(benchDir, '.build'), cssRoot: join(benchDir, 'css'), port: 8791 });
const executablePath = defaultChromePath();
if (!executablePath) {
  console.warn('No system Chrome found; using the Chromium bundled with Playwright. The official run uses Chrome.');
}
const browser = await chromium.launch({
  headless: false,
  args: ['--headless=new', '--window-size=1000,800', '--js-flags=--expose-gc', '--enable-benchmarking'],
  ...(executablePath ? { executablePath } : {}),
});

/** Runs in the page. Returns every sample of every operation. */
const measureInPage = async (): Promise<Record<string, number[]>> => {
  const $ = (s: string) => document.querySelector(s) as HTMLElement;
  const gc = () => (window as any).gc();
  const time = (el: HTMLElement): number => {
    const t = performance.now();
    el.click();
    return performance.now() - t;
  };
  const out: Record<string, number[]> = {};
  const add = (name: string, ms: number) => (out[name] ??= []).push(ms);
  const expect = (n: number, where: string) => {
    const rows = document.querySelectorAll('tbody>tr').length;
    if (rows !== n) throw new Error(`${where}: expected ${n} rows, found ${rows}`);
  };
  const run = $('#run'),
    runlots = $('#runlots'),
    addBtn = $('#add'),
    update = $('#update'),
    clear = $('#clear'),
    swap = $('#swaprows');
  /** The time of one click, from `targets.length` clicks timed together: the page's clock moves in 5 µs steps. */
  const timeEach = (targets: HTMLElement[]): number => {
    const t = performance.now();
    for (let i = 0; i < targets.length; i++) targets[i]!.click();
    return (performance.now() - t) / targets.length;
  };
  /** Runs `clicks` three times, with time after each for the compile V8 runs on another thread to arrive. */
  const settle = async (clicks: () => void): Promise<void> => {
    for (let pass = 0; pass < 3; pass++) {
      clicks();
      await new Promise<void>((done) => setTimeout(done, 40));
    }
  };
  const selectLinks = (from: number, count: number): HTMLElement[] =>
    Array.from({ length: count }, (_, i) => $(`tbody>tr:nth-of-type(${((from + i) % 50) + 2})>td:nth-of-type(2)>a`));
  const removeIcons = (count: number): HTMLElement[] =>
    Array.from({ length: count }, (_, i) => $(`tbody>tr:nth-of-type(${i + 3})>td:nth-of-type(3)>a>span`));
  const tenSwaps = new Array<HTMLElement>(10).fill(swap);

  for (let i = 0; i < 8; i++) {
    run.click();
    clear.click();
  }
  for (let i = 0; i < 3; i++) {
    run.click();
    addBtn.click();
    update.click();
    swap.click();
    clear.click();
  }
  for (let i = 0; i < 2; i++) {
    runlots.click();
    clear.click();
  }

  for (let i = 0; i < 20; i++) {
    gc();
    add('create 1k', time(run));
    expect(1000, 'create');
    gc();
    add('clear 1k', time(clear));
    expect(0, 'clear');
  }
  run.click();
  for (let i = 0; i < 20; i++) {
    gc();
    add('replace 1k', time(run));
    expect(1000, 'replace');
  }

  // Each short operation: settle, then a table that has never been laid out (the pause lets a frame render), then the samples.
  await settle(() => {
    for (let table = 0; table < 4; table++) {
      run.click();
      for (let i = 0; i < 50; i++) update.click();
    }
  });
  run.click();
  for (let i = 0; i < 40; i++) add('update every 10th', time(update));

  await settle(() => {
    for (const link of selectLinks(0, 1000)) link.click();
  });
  run.click();
  for (let i = 0; i < 40; i++) add('select', timeEach(selectLinks(i * 10, 10)));

  await settle(() => {
    for (let i = 0; i < 1000; i++) swap.click();
  });
  run.click();
  for (let i = 0; i < 40; i++) add('swap', timeEach(tenSwaps));

  await settle(() => {
    for (let table = 0; table < 4; table++) {
      run.click();
      for (let i = 0; i < 25; i++) for (const icon of removeIcons(10)) icon.click();
    }
  });
  clear.click();
  run.click();
  for (let i = 0; i < 20; i++) add('remove', timeEach(removeIcons(10)));
  expect(800, 'remove');
  clear.click();

  for (let i = 0; i < 20; i++) {
    run.click();
    gc();
    add('append 1k', time(addBtn));
    expect(2000, 'append');
    clear.click();
  }
  for (let i = 0; i < 6; i++) {
    gc();
    add('create 10k', time(runlots));
    expect(10000, 'create 10k');
    gc();
    add('clear 10k', time(clear));
    expect(0, 'clear 10k');
  }
  return out;
};

const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;
const sorted = (xs: number[]): number[] => [...xs].sort((a, b) => a - b);
const median = (xs: number[]): number => {
  const s = sorted(xs);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
const trimmed = (xs: number[]): number => {
  const s = sorted(xs);
  const cut = Math.floor(s.length / 10);
  return mean(s.slice(cut, s.length - cut));
};

/** pages[label][operation] = one figure per round */
const pages: Record<string, Record<string, number[]>> = Object.fromEntries(labels.map((l) => [l, {}]));
for (let round = 0; round < rounds; round++) {
  const order = labels.map((_, i) => labels[(i + round) % labels.length]!);
  for (const label of order) {
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.port}/${label}/index.html`, { waitUntil: 'networkidle' });
    await page.waitForSelector('#run');
    const samples = await page.evaluate(measureInPage);
    for (const [name, values] of Object.entries(samples)) (pages[label]![name] ??= []).push(trimmed(values));
    await page.close();
  }
  if ((round + 1) % 5 === 0) {
    busiest = Math.max(busiest, await busy(500));
    process.stdout.write(`round ${round + 1}/${rounds}\n`);
  }
}
await browser.close();
await server.close();
busiest = Math.max(busiest, await busy(500));

/** 95% bootstrap interval of the median of the per-round ratios */
const interval = (ratios: number[]): [number, number] => {
  let seed = 4242;
  const rand = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const medians: number[] = [];
  for (let i = 0; i < 4000; i++) medians.push(median(ratios.map(() => ratios[Math.floor(rand() * ratios.length)]!)));
  const s = sorted(medians);
  return [s[100]!, s[3899]!];
};

const [base, ...others] = labels as [string, ...string[]];
console.log(
  `\nscript only, ms per operation: median over ${rounds} pages. Ratio: median of the per-round label/${base}, with its 95% interval.`,
);
for (const name of Object.keys(pages[base]!)) {
  const a = pages[base]![name]!;
  let line = `${name.padEnd(18)} ${base} ${median(a).toFixed(4)}`;
  for (const o of others) {
    const b = pages[o]![name]!;
    const ratios = b.map((v, i) => v / a[i]!);
    const [lo, hi] = interval(ratios);
    const verdict = lo > 1 ? 'SLOWER' : hi < 1 ? 'faster' : 'same';
    line += ` | ${o} ${median(b).toFixed(4)} ${median(ratios).toFixed(3)}x [${lo.toFixed(3)}, ${hi.toFixed(3)}] ${verdict}`;
  }
  console.log(line);
}
if (busiest > 0.1)
  console.log(
    `\nNOT IDLE: ${(busiest * 100).toFixed(0)}% of the processors were busy at one point. Do not use these figures.`,
  );
