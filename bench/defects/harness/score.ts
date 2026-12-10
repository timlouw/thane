/**
 * Scores finished runs. A run is a directory named `<spec>-<arm>-<n>`, as an agent left it. For each one: its
 * arm's check, then a production build with the visible and the hidden tests on it, and the agent's own log of
 * `./check` and `./test` runs. A hidden test that fails is run a second time, and counts as a defect of its
 * category only when it fails again; one that then passes is listed as flaky.
 *
 * A run that does not build has every hidden test of its spec as a defect: nothing of it works.
 *
 * Writes `results.json` beside the runs and prints a line a run.
 *
 * Usage: bun bench/defects/harness/score.ts <runs dir> [out.json] [--only <run name>]
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Category } from './app.ts';
import { type Arm, type Spec, isArm, isSpec, specDir } from './arms.ts';
import { check } from './check.ts';
import { type Result, runFile } from './test.ts';

export interface Failed {
  name: string;
  category?: Category;
  error: string;
}

/** What the agent's session cost, when whoever ran it left `session.json` in the run (harness/session.ts) */
export interface Session {
  model: string;
  ms: number;
  turns: number;
  toolCalls: number;
  tokens: { input: number; cacheWrite: number; cacheRead: number; output: number };
  usd: number;
  /** paths outside the run directory the session read or wrote, which the prompt forbids */
  outside: string[];
}

export interface Score {
  run: string;
  spec: Spec;
  arm: Arm;
  n: number;
  /** runs of `./check` and of `./test` the agent used, of the 15 it has */
  checks: number;
  tests: number;
  /** the run of the first `./test` that passed, counting both commands; null when none did */
  greenAfter: number | null;
  /** whether the agent's last `./test` passed: what it believed it shipped */
  leftGreen: boolean;
  checkOk: boolean;
  built: boolean;
  visible: { passed: number; total: number };
  hidden: { passed: number; total: number };
  /** failed hidden tests, by category: the run's defects */
  defects: Partial<Record<Category, number>>;
  /** hidden tests of each category the spec has */
  tested: Partial<Record<Category, number>>;
  failedHidden: Failed[];
  failedVisible: Failed[];
  flaky: string[];
  session?: Session;
}

interface Logged {
  cmd: 'check' | 'test';
  ok: boolean;
}

const RUN_NAME = /^([a-z]+)-([a-z]+)-(\d+)$/;
const failures = (results: Result[]): Failed[] =>
  results
    .filter((r) => !r.ok)
    .map((r) => ({ name: r.name, ...(r.category ? { category: r.category } : {}), error: r.error ?? '' }));

export async function score(dir: string, run: string): Promise<Score> {
  const [, spec, arm, n] = RUN_NAME.exec(run)!;
  if (!isSpec(spec!) || !isArm(arm!)) throw new Error(`${run}: not <spec>-<arm>-<n>`);
  const logFile = join(dir, '.runlog');
  const log: Logged[] = existsSync(logFile)
    ? readFileSync(logFile, 'utf8')
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as Logged)
    : [];
  const firstGreen = log.findIndex((entry) => entry.cmd === 'test' && entry.ok);
  const lastTest = log.findLast((entry) => entry.cmd === 'test');
  const checked = await check(dir);
  const visible = await runFile(dir, join(specDir(spec), 'visible.ts'));
  const hidden = await runFile(dir, join(specDir(spec), 'hidden.ts'));
  let failedHidden = failures(hidden.results);
  const flaky: string[] = [];
  if (hidden.build.ok && failedHidden.length > 0) {
    const again = await runFile(dir, join(specDir(spec), 'hidden.ts'));
    const stillFailing = new Set(again.results.filter((r) => !r.ok).map((r) => r.name));
    flaky.push(...failedHidden.filter((f) => !stillFailing.has(f.name)).map((f) => f.name));
    failedHidden = failedHidden.filter((f) => stillFailing.has(f.name));
  }
  const defects: Partial<Record<Category, number>> = {};
  const tested: Partial<Record<Category, number>> = {};
  for (const r of hidden.results) if (r.category) tested[r.category] = (tested[r.category] ?? 0) + 1;
  for (const category of Object.keys(tested) as Category[]) defects[category] = 0;
  for (const f of failedHidden) if (f.category) defects[f.category] = (defects[f.category] ?? 0) + 1;
  const sessionFile = join(dir, 'session.json');
  return {
    run,
    spec,
    arm,
    n: Number(n),
    checks: log.filter((entry) => entry.cmd === 'check').length,
    tests: log.filter((entry) => entry.cmd === 'test').length,
    greenAfter: firstGreen < 0 ? null : firstGreen + 1,
    leftGreen: lastTest?.ok === true,
    checkOk: checked.ok,
    built: hidden.build.ok,
    visible: { passed: visible.results.filter((r) => r.ok).length, total: visible.results.length },
    hidden: { passed: hidden.results.length - failedHidden.length, total: hidden.results.length },
    defects,
    tested,
    failedHidden,
    failedVisible: failures(visible.results),
    flaky,
    ...(existsSync(sessionFile) ? { session: JSON.parse(readFileSync(sessionFile, 'utf8')) as Session } : {}),
  };
}

export const defectsOf = (s: Score): number => Object.values(s.defects).reduce((sum, count) => sum + count, 0);

if (import.meta.main) {
  const args = process.argv.slice(2);
  const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : undefined;
  const [runsArg, outArg] = args.filter((arg, i) => !arg.startsWith('--') && args[i - 1] !== '--only');
  if (runsArg === undefined) throw new Error('usage: score.ts <runs dir> [out.json] [--only <run name>]');
  const runs = resolve(runsArg);
  const out = outArg ? resolve(outArg) : join(runs, '..', 'results.json');
  const before: Score[] = only && existsSync(out) ? (JSON.parse(readFileSync(out, 'utf8')) as Score[]) : [];
  const scores: Score[] = before.filter((s) => s.run !== only);
  for (const run of readdirSync(runs).sort()) {
    if (!RUN_NAME.test(run) || (only !== undefined && run !== only)) continue;
    const s = await score(join(runs, run), run);
    scores.push(s);
    const byCategory = Object.entries(s.defects)
      .map(([category, count]) => `${category} ${count}/${s.tested[category as Category]}`)
      .join('  ');
    console.log(
      `${s.run.padEnd(20)} check ${s.checkOk ? 'ok ' : 'ERR'}  ${s.built ? '' : 'NO BUILD  '}` +
        `visible ${s.visible.passed}/${s.visible.total}  hidden ${s.hidden.passed}/${s.hidden.total}  ` +
        `defects ${defectsOf(s)} (${byCategory})  runs ${s.checks + s.tests}` +
        (s.flaky.length > 0 ? `  flaky ${s.flaky.length}` : ''),
    );
  }
  scores.sort((a, b) => a.run.localeCompare(b.run, 'en', { numeric: true }));
  writeFileSync(out, `${JSON.stringify(scores, null, 2)}\n`);
  console.log(`\n${scores.length} runs → ${out}`);
}
