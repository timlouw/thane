/**
 * ReactiveScript's rejected programs, in Thane: docs/benchmarks/reactivescript-scenarios.md says what Thane does
 * with each program that ReactiveScript's checker refuses, and this test keeps the page true.
 *
 * The fixtures are the files of ./reactivescript-scenarios, one for each of ReactiveScript's scenarios. A section
 * `## 2. W-2: correct` is one rejected program, by its place in the scenario and the rule that refuses it there,
 * with what Thane does with its port:
 *   - `refused (THANE419)`: the section holds the port and what the build prints for it, and the build has to
 *     print exactly that
 *   - `correct` and `misbehaves`: the port builds with nothing reported, so it is a file of e2e/scenarios-app,
 *     which the section names. Its test in e2e/tests/scenarios.spec.ts runs it, and is marked as an expected
 *     failure when the port misbehaves
 *   - `no equivalent`: Thane has nothing the program could be written with, and the section says what is missing
 */
import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkFiles } from './examples.js';

const FIXTURES = join(import.meta.dir, 'reactivescript-scenarios');
const PORTS = 'e2e/scenarios-app/ports';
const SPEC = 'e2e/tests/scenarios.spec.ts';
const PAGE = 'docs/benchmarks/reactivescript-scenarios.md';

type Outcome = 'refused' | 'correct' | 'misbehaves' | 'no equivalent';

interface Program {
  /** `S-core-1.2`: the scenario and the program's place among its rejected variants */
  id: string;
  /** What refuses it in ReactiveScript, as the scenario writes it: `W-2`, `STALE_WRITE_BACK` */
  label: string;
  outcome: Outcome;
  /** refused: the code of the diagnostic that refuses it */
  code: string | null;
  /** refused: the port, and what the build prints for it */
  port: string | null;
  prints: string | null;
  /** correct, misbehaves: the file of the port, from the repository's root */
  file: string | null;
}

const HEADING = /^## (\d+)\. (\S+): (refused|correct|misbehaves|no equivalent)(?: \((\w+)\))?$/;
const block = (section: string, language: string): string | null =>
  new RegExp(`^\`\`\`${language}\\n([\\s\\S]*?)\\n\`\`\`$`, 'm').exec(section)?.[1] ?? null;

/** The programs of a fixture, and what is wrong with its layout */
const readFixture = (name: string, text: string): { programs: Program[]; problems: string[] } => {
  const programs: Program[] = [];
  const problems: string[] = [];
  const [head = '', ...sections] = text.replace(/\r\n/g, '\n').split(/^(?=## )/m);
  if (!head.startsWith(`# ${name}: `)) problems.push(`${name}: its first line is \`# ${name}: the scenario's name\``);
  for (const section of sections) {
    const heading = HEADING.exec(section.split('\n')[0]!);
    if (!heading) {
      problems.push(`${name}: a heading is \`## 2. W-2: correct\`, and one is \`${section.split('\n')[0]}\``);
      continue;
    }
    const [, n, label, outcome, code] = heading as unknown as [string, string, string, Outcome, string | undefined];
    const id = `${name}.${n}`;
    const port = block(section, 'ts');
    const prints = block(section, 'text');
    const file = /^Port: `([\w./-]+)`$/m.exec(section)?.[1] ?? null;
    const runs = outcome === 'correct' || outcome === 'misbehaves';
    if ((outcome === 'refused') !== (code !== undefined)) problems.push(`${id}: only a refused program names a code`);
    if ((outcome === 'refused') !== (port !== null && prints !== null))
      problems.push(`${id}: only a refused program has its port and what the build prints`);
    if (runs !== (file !== null))
      problems.push(`${id}: a program that builds names its port, \`Port: …\`, and no other`);
    programs.push({ id, label, outcome, code: code ?? null, port, prints, file });
  }
  return { programs, problems };
};

const root = process.cwd();
const read = (path: string): string => readFileSync(join(root, path), 'utf8').replace(/\r\n/g, '\n');
const fixtures = readdirSync(FIXTURES)
  .filter((file) => file.endsWith('.md'))
  .sort()
  .map((file) => readFixture(file.slice(0, -3), readFileSync(join(FIXTURES, file), 'utf8')));
const programs = fixtures.flatMap((fixture) => fixture.programs);
const prelude = read(`${PORTS}/prelude.ts`);
const spec = read(SPEC);

/** The test of a program in the e2e spec, from its title to the next test; null when it has none */
const specTest = (id: string): string | null => {
  const start = spec.indexOf(`\ntest('${id} `);
  if (start < 0) return null;
  const end = spec.indexOf('\ntest(', start + 1);
  return spec.slice(start, end < 0 ? undefined : end);
};

/** How the page's table writes what Thane does with a program */
const inTable = ({ outcome, code }: Program): string =>
  outcome === 'refused'
    ? code!.startsWith('TS')
      ? `refused by the type check (${code})`
      : `refused (${code})`
    : outcome === 'no equivalent'
      ? 'no equivalent'
      : `builds, and ${outcome === 'correct' ? 'is correct' : 'misbehaves'}`;

describe('the fixtures of the ReactiveScript scenarios', () => {
  test('each is laid out as its scenario, a section for each rejected program', () => {
    expect(programs.length).toBeGreaterThan(0);
    expect(fixtures.flatMap((fixture) => fixture.problems)).toEqual([]);
  });

  test('the ports that build are the files of the scenarios app, and each has its test there', () => {
    const named = programs.flatMap((program) => (program.file ? [program.file] : [])).sort();
    const files = readdirSync(join(root, PORTS))
      .filter((file) => file !== 'prelude.ts')
      .map((file) => `${PORTS}/${file}`)
      .sort();
    expect(named).toEqual(files);

    const main = read('e2e/scenarios-app/main.ts');
    const problems: string[] = [];
    for (const program of programs.filter((program) => program.file)) {
      const port = program.file!.slice(PORTS.length + 1, -3);
      if (!main.includes(`'${port}': `)) problems.push(`${program.id}: main.ts does not mount ${port}`);
      const ran = specTest(program.id);
      if (ran === null) problems.push(`${program.id}: no test in ${SPEC}`);
      else if (!ran.includes(`'${port}'`)) problems.push(`${program.id}: its test does not open ${port}`);
      else if (ran.includes('test.fail()') !== (program.outcome === 'misbehaves'))
        problems.push(`${program.id}: an expected failure is a port that misbehaves, and no other`);
    }
    expect(problems).toEqual([]);
    // No test for a program that does not run
    const tested = [...spec.matchAll(/\ntest\('(S-[\w-]+\.\d+) /g)].map((match) => match[1]!).sort();
    expect(tested).toEqual(
      programs
        .filter((program) => program.file)
        .map((program) => program.id)
        .sort(),
    );
  });
});

describe('every port does what its fixture says', () => {
  for (const program of programs) {
    if (program.outcome === 'refused') {
      test(`${program.id} ${program.label}: the build refuses it with ${program.code}`, async () => {
        expect(program.prints).toContain(` error ${program.code}: `);
        expect(await checkFiles({ 'src/main.ts': `${program.port}\n`, 'src/prelude.ts': prelude })).toBe(
          program.prints!,
        );
      }, 60_000);
    } else if (program.file) {
      test(`${program.id} ${program.label}: builds, with nothing reported`, async () => {
        expect(await checkFiles({ 'src/main.ts': read(program.file!), 'src/prelude.ts': prelude })).toBe('');
      }, 60_000);
    }
  }
});

describe(`${PAGE} says what the fixtures say`, () => {
  const page = read(PAGE);

  test('its table has a row for each program, with what Thane does with it', () => {
    const rows = [...page.matchAll(/^\| (S-[\w-]+\.\d+) \| `([^`]+)` \| .+ \| ([^|]+) \|$/gm)].map(
      ([, id, label, thane]) => `${id} ${label}: ${thane!.trim()}`,
    );
    const said = programs.map((program) => `${program.id} ${program.label}: ${inTable(program)}`);
    expect(rows.sort()).toEqual(said.sort());
  });

  test('its counts are the counts of the fixtures', () => {
    const count = (of: (program: Program) => boolean): number => programs.filter(of).length;
    const counted = Object.fromEntries(
      [...page.matchAll(/^\|\s*\*{0,2}([A-Z][^|*]+?)\*{0,2}\s*\|\s*\*{0,2}(\d+)\*{0,2}\s*\|$/gm)].map(([, what, n]) => [
        what,
        Number(n),
      ]),
    );
    expect(counted).toEqual({
      'Refused by the build': count((program) => program.outcome === 'refused'),
      'Builds, and is correct': count((program) => program.outcome === 'correct'),
      'Builds, and misbehaves': count((program) => program.outcome === 'misbehaves'),
      'Ported': count((program) => program.outcome !== 'no equivalent'),
      'No equivalent in Thane': count((program) => program.outcome === 'no equivalent'),
      'In scope': programs.length,
    });
  });
});

describe('the reading of a fixture', () => {
  const lines = (...text: string[]): string => text.join('\n');
  const REFUSED = [
    '## 1. W-1: refused (THANE419)',
    '',
    'Why.',
    '',
    '```ts',
    'a(1);',
    '```',
    '',
    '```text',
    'x',
    '```',
    '',
  ];

  test('a section is one program: its place, what refuses it, and what Thane does with it', () => {
    const fixture = lines(
      '# S-core-1: the counter',
      '',
      ...REFUSED,
      '## 2. W-2: correct',
      '',
      'Why.',
      '',
      'Port: `e2e/scenarios-app/ports/core-1-2.ts`',
      '',
      '## 3. CYCLE: no equivalent',
      '',
      'Why.',
    );
    expect(readFixture('S-core-1', fixture)).toEqual({
      problems: [],
      programs: [
        {
          id: 'S-core-1.1',
          label: 'W-1',
          outcome: 'refused',
          code: 'THANE419',
          port: 'a(1);',
          prints: 'x',
          file: null,
        },
        {
          id: 'S-core-1.2',
          label: 'W-2',
          outcome: 'correct',
          code: null,
          port: null,
          prints: null,
          file: 'e2e/scenarios-app/ports/core-1-2.ts',
        },
        {
          id: 'S-core-1.3',
          label: 'CYCLE',
          outcome: 'no equivalent',
          code: null,
          port: null,
          prints: null,
          file: null,
        },
      ],
    });
  });

  test('reports a section that does not hold what its outcome needs', () => {
    const fixture = lines(
      '# S-core-2: another',
      '',
      '## 1. W-1: refused',
      '',
      '## 2. W-2: misbehaves',
      '',
      ...REFUSED.slice(4),
      '## 3. W-3: broken',
    );
    expect(readFixture('S-core-1', fixture).problems).toEqual([
      "S-core-1: its first line is `# S-core-1: the scenario's name`",
      'S-core-1.1: only a refused program names a code',
      'S-core-1.1: only a refused program has its port and what the build prints',
      'S-core-1.2: only a refused program has its port and what the build prints',
      'S-core-1.2: a program that builds names its port, `Port: …`, and no other',
      'S-core-1: a heading is `## 2. W-2: correct`, and one is `## 3. W-3: broken`',
    ]);
  });
});
