/**
 * Proves the suite before anything is measured with it.
 *
 *   - Every reference app (reference/<spec>/<arm>) passes its arm's check, and every visible and hidden test, on
 *     a production build and on a development build: a hidden test can be passed in each framework.
 *   - Every naive draft (naive/<spec>, React) passes the check and the visible tests, and fails at least one
 *     hidden test of every category its spec has: the hidden tests find what the visible ones let through.
 *
 * Exits 1 when either does not hold.
 *
 * Usage: bun bench/defects/harness/validate.ts [spec …]
 */
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Category } from './app.ts';
import { ARMS, type Arm, FACTS, ROOT, SPECS, type Spec, isSpec, specDir } from './arms.ts';
import { check } from './check.ts';
import { removeRun, scaffold } from './scaffold.ts';
import { type Ran, runFile } from './test.ts';

const passed = (ran: Ran): string => `${ran.results.filter((r) => r.ok).length}/${ran.results.length}`;
const allPassed = (ran: Ran): boolean => ran.build.ok && ran.results.every((r) => r.ok);
const failedNames = (ran: Ran): string =>
  ran.results
    .filter((r) => !r.ok)
    .map((r) => `\n      ✗ ${r.name}: ${r.error}`)
    .join('');

const named = process.argv.slice(2);
for (const name of named) if (!isSpec(name)) throw new Error(`No spec named ${name}`);
const specs: readonly Spec[] = named.length > 0 ? (named as Spec[]) : SPECS;
const work = mkdtempSync(join(tmpdir(), 'defects-'));
let ok = true;

async function reference(spec: Spec, arm: Arm): Promise<void> {
  const dir = scaffold(spec, arm, join(work, `${spec}-${arm}`), 'reference');
  try {
    const checked = await check(dir);
    const parts = [`check ${checked.ok ? 'ok' : 'FAILED'}`];
    let good = checked.ok;
    let detail = checked.ok ? '' : `\n      ${checked.out.replace(/\n/g, '\n      ')}`;
    for (const dev of [false, true]) {
      for (const file of ['visible', 'hidden']) {
        const ran = await runFile(dir, join(specDir(spec), `${file}.ts`), { dev });
        parts.push(`${file}${dev ? ' (dev)' : ''} ${passed(ran)}`);
        good &&= allPassed(ran);
        detail += failedNames(ran);
      }
    }
    console.log(`  ${good ? '✓' : '✗'} ${FACTS[arm].title.padEnd(15)} ${parts.join('  ')}${detail}`);
    ok &&= good;
  } finally {
    removeRun(dir);
  }
}

async function naive(spec: Spec): Promise<void> {
  const dir = scaffold(spec, 'react', join(work, `${spec}-naive`), 'naive');
  try {
    const checked = await check(dir);
    const visible = await runFile(dir, join(specDir(spec), 'visible.ts'), { dev: true });
    const hidden = await runFile(dir, join(specDir(spec), 'hidden.ts'));
    const byCategory = new Map<Category, { failed: number; total: number }>();
    for (const result of hidden.results) {
      const counts = byCategory.get(result.category!) ?? { failed: 0, total: 0 };
      counts.total++;
      if (!result.ok) counts.failed++;
      byCategory.set(result.category!, counts);
    }
    const found = [...byCategory].map(([category, { failed, total }]) => `${category} ${failed}/${total}`).join('  ');
    const good =
      checked.ok && allPassed(visible) && hidden.build.ok && [...byCategory.values()].every(({ failed }) => failed > 0);
    console.log(
      `  ${good ? '✓' : '✗'} ${'naive draft'.padEnd(15)} check ${checked.ok ? 'ok' : 'FAILED'}  ` +
        `visible ${passed(visible)}  hidden tests failed: ${found}`,
    );
    ok &&= good;
  } finally {
    removeRun(dir);
  }
}

try {
  for (const spec of specs) {
    console.log(spec);
    for (const arm of ARMS) {
      if (existsSync(join(ROOT, 'reference', spec, arm))) await reference(spec, arm);
      else {
        console.log(`  ✗ ${FACTS[arm].title.padEnd(15)} no reference`);
        ok = false;
      }
    }
    await naive(spec);
  }
} finally {
  removeRun(work);
}
console.log(ok ? '\nThe suite holds.' : '\nThe suite does not hold.');
process.exit(ok ? 0 : 1);
