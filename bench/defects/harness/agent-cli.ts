/**
 * What an agent runs in its directory: `./check` (its arm's compiler feedback) and `./test` (the visible tests,
 * on a development build). Every run is a line of `.runlog` (when it ended, how long it took, how it went),
 * which the score reads. A directory has 15 runs: the sixteenth is refused.
 *
 * Usage: bun bench/defects/harness/agent-cli.ts <check|test> <dir>
 */
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { check } from './check.ts';
import { printResults, runFile } from './test.ts';

export const RUNS_ALLOWED = 15;

const [command, dirArg] = process.argv.slice(2);
if ((command !== 'check' && command !== 'test') || dirArg === undefined) {
  console.error('usage: agent-cli.ts <check|test> <dir>');
  process.exit(2);
}
const dir = resolve(dirArg);
const logFile = join(dir, '.runlog');
const used = existsSync(logFile) ? readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean).length : 0;
if (used >= RUNS_ALLOWED) {
  console.log(`All ${RUNS_ALLOWED} runs of ./check and ./test are used: finish with what you have.`);
  process.exit(2);
}
const started = Date.now();
const log = (entry: object): void =>
  appendFileSync(
    logFile,
    `${JSON.stringify({ at: new Date().toISOString(), ms: Date.now() - started, cmd: command, ...entry })}\n`,
  );
const left = (): string => `(${RUNS_ALLOWED - used - 1} of ${RUNS_ALLOWED} runs left)`;

if (command === 'check') {
  const checked = await check(dir);
  console.log(checked.out);
  console.log(`\n${left()}`);
  log({ ok: checked.ok, out: checked.out.slice(0, 4000) });
  process.exit(checked.ok ? 0 : 1);
}

const ran = await runFile(dir, join(dir, 'tests', 'visible.ts'), { dev: true });
const passed = printResults(ran);
// What the page wrote to its console, each line once, with the tests that printed it
const seen = new Map<string, { text: string; names: string[] }>();
for (const result of ran.results) {
  for (const line of result.logs) {
    const first = line.split('\n')[0]!;
    if (!seen.has(first)) seen.set(first, { text: line, names: [] });
    seen.get(first)!.names.push(result.name);
  }
}
if (seen.size > 0) {
  console.log(`\nconsole warnings and errors (${seen.size}):`);
  for (const { text, names } of [...seen.values()].slice(0, 20)) {
    console.log(`- ${text}\n  (in ${names.length} test(s), first: ${names[0]})`);
  }
  if (seen.size > 20) console.log(`- … ${seen.size - 20} more`);
}
console.log(`\n${left()}`);
const ok = ran.build.ok && passed === ran.results.length;
log({ ok, build: ran.build.ok, passed, total: ran.results.length });
process.exit(ok ? 0 : 1);
