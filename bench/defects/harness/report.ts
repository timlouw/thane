/**
 * The tables of a results page, from the scores of a set of runs (score.ts): defects per run by framework, by
 * category and by spec, each as a median with its range, the hidden tests that failed, and what a session took.
 * Markdown, on standard output.
 *
 * A defect is a hidden test that failed. A category's runs are the runs of the specs that test it.
 *
 * Usage: bun bench/defects/harness/report.ts <results.json>
 */
import { readFileSync } from 'node:fs';
import { CATEGORIES, type Category } from './app.ts';
import { ARMS, type Arm, FACTS, SPECS } from './arms.ts';
import { type Score, defectsOf } from './score.ts';

const file = process.argv[2];
if (file === undefined) {
  console.error('usage: report.ts <results.json>');
  process.exit(2);
}
const scores = JSON.parse(readFileSync(file, 'utf8')) as Score[];

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};
const number = (value: number): string => (Number.isInteger(value) ? String(value) : value.toFixed(1));
/** `2 (0 to 5)`: the median with the least and the most */
const spread = (values: number[]): string =>
  values.length === 0 ? '' : `${number(median(values))} (${Math.min(...values)} to ${Math.max(...values)})`;
const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);
const table = (head: string[], rows: string[][], right: number[] = []): string =>
  [
    `| ${head.join(' | ')} |`,
    `| ${head.map((_, i) => (right.includes(i) ? '---:' : ':---')).join(' | ')} |`,
    ...rows.map((row) => `| ${row.join(' | ')} |`),
  ].join('\n');

const arms = ARMS.filter((arm) => scores.some((s) => s.arm === arm));
const of = (arm: Arm, spec?: string): Score[] =>
  scores.filter((s) => s.arm === arm && (spec === undefined || s.spec === spec));
const titles = arms.map((arm) => FACTS[arm].title);
const rightOf = (count: number): number[] => Array.from({ length: count }, (_, i) => i + 1);

console.log('### Defects per run\n');
console.log(
  table(
    ['Framework', 'Runs', 'Runs with no defect', 'Defects per run: median (least to most)', 'Hidden tests failed'],
    arms.map((arm) => {
      const runs = of(arm);
      return [
        FACTS[arm].title,
        String(runs.length),
        String(runs.filter((s) => defectsOf(s) === 0 && s.built).length),
        spread(runs.map(defectsOf)),
        `${sum(runs.map(defectsOf))} of ${sum(runs.map((s) => s.hidden.total))}`,
      ];
    }),
    [1, 2, 3, 4],
  ),
);

console.log('\n### By category\n');
console.log(
  table(
    ['Defect', 'Specs', ...titles],
    (Object.keys(CATEGORIES) as Category[]).map((category) => {
      const tests = (s: Score): boolean => s.tested[category] !== undefined;
      const specs = SPECS.filter((spec) => scores.some((s) => s.spec === spec && tests(s)));
      return [
        CATEGORIES[category],
        specs.join(', '),
        ...arms.map((arm) => {
          const runs = of(arm).filter(tests);
          const failed = sum(runs.map((s) => s.defects[category] ?? 0));
          return `${spread(runs.map((s) => s.defects[category] ?? 0))}; ${failed} of ${sum(runs.map((s) => s.tested[category]!))}`;
        }),
      ];
    }),
    rightOf(arms.length).map((i) => i + 1),
  ),
);

console.log('\n### By spec\n');
console.log(
  table(
    ['Spec', 'Hidden tests', ...titles],
    SPECS.filter((spec) => scores.some((s) => s.spec === spec)).map((spec) => [
      spec,
      String(scores.find((s) => s.spec === spec)!.hidden.total),
      ...arms.map((arm) => {
        const runs = of(arm, spec).sort((a, b) => a.n - b.n);
        return `${runs.map((s) => (s.built ? String(defectsOf(s)) : 'no build')).join(', ')}; median ${number(median(runs.map(defectsOf)))}`;
      }),
    ]),
    rightOf(arms.length + 1),
  ),
);

console.log('\n### The hidden tests that failed\n');
for (const spec of SPECS) {
  const failed = new Map<string, Partial<Record<Arm, number>>>();
  for (const s of scores.filter((score) => score.spec === spec)) {
    for (const f of s.failedHidden) {
      const counts = failed.get(`${f.category}: ${f.name}`) ?? {};
      counts[s.arm] = (counts[s.arm] ?? 0) + 1;
      failed.set(`${f.category}: ${f.name}`, counts);
    }
  }
  if (failed.size === 0) continue;
  console.log(`**${spec}** (runs that failed the test, of ${Math.max(...arms.map((arm) => of(arm, spec).length))})\n`);
  console.log(
    table(
      ['Test', ...titles],
      [...failed]
        .sort((a, b) => sum(Object.values(b[1])) - sum(Object.values(a[1])))
        .map(([name, counts]) => [name, ...arms.map((arm) => String(counts[arm] ?? 0))]),
      rightOf(arms.length),
    ),
  );
  console.log('');
}

console.log('### What a session took\n');
console.log(
  table(
    [
      'Framework',
      'Runs of `./check` and `./test`: median (least to most)',
      'Left with the visible tests passing',
      'Minutes: median',
      'Output tokens: median',
      'Cost: median',
      'Cost: all runs',
    ],
    arms.map((arm) => {
      const runs = of(arm);
      const sessions = runs.flatMap((s) => (s.session ? [s.session] : []));
      return [
        FACTS[arm].title,
        spread(runs.map((s) => s.checks + s.tests)),
        `${runs.filter((s) => s.leftGreen).length} of ${runs.length}`,
        sessions.length > 0 ? number(median(sessions.map((session) => session.ms / 60000))) : '',
        sessions.length > 0 ? String(Math.round(median(sessions.map((session) => session.tokens.output)))) : '',
        sessions.length > 0 ? `$${median(sessions.map((session) => session.usd)).toFixed(2)}` : '',
        sessions.length > 0 ? `$${sum(sessions.map((session) => session.usd)).toFixed(2)}` : '',
      ];
    }),
    [1, 2, 3, 4, 5, 6],
  ),
);

const flaky = scores.filter((s) => s.flaky.length > 0);
const unbuilt = scores.filter((s) => !s.built);
// `collect.ts` names a session's own saved output as that: it is no file of another's
const OWN = 'its own saved output';
const outside = scores.filter((s) => (s.session?.outside ?? []).some((path) => !path.startsWith(OWN)));
const saved = scores.filter((s) => (s.session?.outside ?? []).some((path) => path.startsWith(OWN)));
const names = (runs: Score[]): string => (runs.length === 0 ? 'none' : runs.map((s) => s.run).join(', '));
console.log(
  `\n${scores.length} runs. Did not build: ${names(unbuilt)}. ` +
    `A hidden test that failed once and passed when run again: ${flaky.length === 0 ? 'none' : flaky.map((s) => `${s.run} (${s.flaky.length})`).join(', ')}. ` +
    `Sessions that named a path outside their directory: ${names(outside)}. ` +
    `Sessions that read their own output where the client had saved it: ${names(saved)}.`,
);
