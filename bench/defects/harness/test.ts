/**
 * Builds an app and runs a file of tests against it, each test on a fresh page.
 *
 * Usage: bun bench/defects/harness/test.ts <dir> <tests.ts> [--dev] [--json]
 */
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Category, Test } from './app.ts';
import { FACTS } from './arms.ts';
import { type Built, armOf, build } from './build.ts';
import { type Outcome, launch, runTest, serve } from './driver.ts';

export interface Result extends Outcome {
  name: string;
  category?: Category;
}

export interface Ran {
  build: Built;
  results: Result[];
}

/** How many pages run at once: each test has its own page and its own backend, so they do not meet */
const AT_ONCE = 4;

export const loadTests = async (file: string): Promise<Test[]> =>
  ((await import(`${pathToFileURL(resolve(file)).href}?at=${Date.now()}`)) as { default: Test[] }).default;

export async function runFile(dir: string, file: string, options: { dev?: boolean } = {}): Promise<Ran> {
  const tests = await loadTests(file);
  const named = (test: Test): Pick<Result, 'name' | 'category'> =>
    test.category === undefined ? { name: test.name } : { name: test.name, category: test.category };
  const built = await build(dir, options);
  const caught = FACTS[armOf(dir)].caught;
  if (!built.ok) {
    const error = `build failed (${built.stage})`;
    return { build: built, results: tests.map((test) => ({ ...named(test), ok: false, error, logs: [] })) };
  }
  const server = serve(built.dist);
  const browser = await launch();
  const results = new Array<Result>(tests.length);
  try {
    let next = 0;
    const worker = async (): Promise<void> => {
      for (let i = next++; i < tests.length; i = next++) {
        const test = tests[i]!;
        results[i] = { ...named(test), ...(await runTest(browser, server.url, test, caught)) };
      }
    };
    await Promise.all(Array.from({ length: Math.min(AT_ONCE, tests.length) }, worker));
  } finally {
    await browser.close();
    server.close();
  }
  return { build: built, results };
}

export const printResults = (ran: Ran): number => {
  if (!ran.build.ok) console.log(`build failed (${ran.build.stage}):\n${ran.build.output}\n`);
  for (const r of ran.results) console.log(`${r.ok ? '✓' : '✗'} ${r.name}${r.ok ? '' : `\n    ${r.error}`}`);
  const passed = ran.results.filter((r) => r.ok).length;
  console.log(`\n${passed}/${ran.results.length} passed`);
  return passed;
};

if (import.meta.main) {
  const [dir, file] = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));
  if (dir === undefined || file === undefined) throw new Error('usage: test.ts <dir> <tests.ts> [--dev] [--json]');
  const ran = await runFile(dir, file, { dev: process.argv.includes('--dev') });
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify({ build: ran.build.ok, results: ran.results }));
    process.exit(0);
  }
  process.exit(printResults(ran) === ran.results.length ? 0 : 1);
}
