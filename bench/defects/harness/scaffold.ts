/**
 * Makes the directory an agent works in, for one arm of one spec: the brief, the API with its types, the visible
 * tests, the arm's project files, the two commands, and the agent's prompt in `.prompt`.
 *
 *   --reference  also copies in the reference app (reference/<spec>/<arm>)
 *   --naive      also copies in the naive draft (naive/<spec>, React): the app a first try gives, which passes the
 *                visible tests and has the defects the hidden tests look for
 *
 * Usage: bun bench/defects/harness/scaffold.ts <spec> <arm> <dir> [--reference | --naive]
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { type Arm, FACTS, HARNESS, ROOT, type Spec, isArm, isSpec, specDir, toolchain } from './arms.ts';
import { linkPackages } from './build.ts';

const RUNS_ALLOWED = 15;
const slashes = (path: string): string => path.replace(/\\/g, '/');

/** A spec's test file as a run directory has it: the `app` types are beside it there */
const testFile = (file: string): string => readFileSync(file, 'utf8').replace("'../../harness/app.ts'", "'./app.ts'");

/** The guide a Thane project has at its root: the installed package's, under the line `thane init` puts first */
const thaneGuide = (): string => {
  const installed = join(toolchain('thane'), 'node_modules', 'thane');
  const version = (JSON.parse(readFileSync(join(installed, 'package.json'), 'utf8')) as { version: string }).version;
  return (
    `This guide is for Thane ${version}, the version \`thane init\` wrote it from; if the app uses a later one, ` +
    '`node_modules/thane/AGENTS.md` is its guide.\n\n' +
    readFileSync(join(installed, 'AGENTS.md'), 'utf8').replace(/\r\n/g, '\n')
  );
};

/**
 * The guide an Angular project has at its root: the best practices the CLI's schematics write as `AGENTS.md` when
 * `ng new` is asked to set a project up for a coding agent (`--ai-config`), from the installed schematics
 */
const angularGuide = (): string =>
  readFileSync(
    join(
      toolchain('angular'),
      'node_modules',
      '@schematics',
      'angular',
      'ai-config',
      'files',
      '__bestPracticesName__.template',
    ),
    'utf8',
  ).replace(/\r\n/g, '\n');

export const promptFor = (arm: Arm, dir: string): string =>
  readFileSync(join(HARNESS, 'prompt.md'), 'utf8')
    .replaceAll('{{LANGUAGE}}', FACTS[arm].language)
    .replaceAll('{{API_TYPES}}', FACTS[arm].apiTypes)
    .replaceAll('{{CHECKER}}', FACTS[arm].checker)
    .replaceAll('{{RUNS}}', String(RUNS_ALLOWED))
    .replaceAll('{{DIR}}', slashes(dir));

export function scaffold(
  spec: Spec,
  arm: Arm,
  dirArg: string,
  source: 'empty' | 'reference' | 'naive' = 'empty',
): string {
  const dir = resolve(dirArg);
  if (existsSync(dir) && readdirSync(dir).length > 0) throw new Error(`${dir} exists and is not empty`);
  const from = specDir(spec);
  mkdirSync(join(dir, 'src'), { recursive: true });
  mkdirSync(join(dir, 'tests'), { recursive: true });
  writeFileSync(join(dir, 'arm'), `${arm}\n`);
  writeFileSync(join(dir, 'spec'), `${spec}\n`);
  cpSync(join(from, 'brief.md'), join(dir, 'BRIEF.md'));
  cpSync(join(from, 'api.js'), join(dir, 'src', 'api.js'));
  cpSync(join(HARNESS, 'flights.js'), join(dir, 'src', 'flights.js'));
  cpSync(join(from, FACTS[arm].apiTypes), join(dir, 'src', FACTS[arm].apiTypes));
  writeFileSync(join(dir, 'tests', 'visible.ts'), testFile(join(from, 'visible.ts')));
  writeFileSync(join(dir, 'tests', 'fixtures.ts'), testFile(join(from, 'fixtures.ts')));
  cpSync(join(HARNESS, 'app.ts'), join(dir, 'tests', 'app.ts'));
  for (const [file, text] of Object.entries(FACTS[arm].files)) {
    mkdirSync(join(dir, file, '..'), { recursive: true });
    writeFileSync(join(dir, file), text);
  }
  if (arm === 'thane') writeFileSync(join(dir, 'AGENTS.md'), thaneGuide());
  if (arm === 'angular') writeFileSync(join(dir, 'AGENTS.md'), angularGuide());
  linkPackages(dir, arm);
  const cli = slashes(join(HARNESS, 'agent-cli.ts'));
  for (const command of ['check', 'test']) {
    writeFileSync(join(dir, command), `#!/bin/sh\nexec bun "${cli}" ${command} "$(cd "$(dirname "$0")" && pwd)"\n`, {
      mode: 0o755,
    });
  }
  if (source === 'reference') cpSync(join(ROOT, 'reference', spec, arm), join(dir, 'src'), { recursive: true });
  if (source === 'naive') {
    if (arm !== 'react') throw new Error('The naive drafts are React apps');
    cpSync(join(ROOT, 'naive', spec), join(dir, 'src'), { recursive: true });
  }
  writeFileSync(join(dir, '.prompt'), promptFor(arm, dir));
  return dir;
}

/**
 * Removes a run directory. Its link to the arm's packages goes first, as a link: the packages stay. The link is a
 * junction on Windows, which is removed as a directory, and a symbolic link elsewhere, which is removed as a file
 */
export function removeRun(dir: string): void {
  const link = join(dir, 'node_modules');
  if (existsSync(link)) (process.platform === 'win32' ? rmdirSync : unlinkSync)(link);
  rmSync(dir, { recursive: true, force: true });
}

if (import.meta.main) {
  const [spec, arm, dir] = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));
  if (spec === undefined || arm === undefined || dir === undefined || !isSpec(spec) || !isArm(arm)) {
    console.error(
      'usage: scaffold.ts <catalogue|cart|stock> <react|solid|rx|thane|angular> <dir> [--reference | --naive]',
    );
    process.exit(2);
  }
  const source = process.argv.includes('--reference')
    ? 'reference'
    : process.argv.includes('--naive')
      ? 'naive'
      : 'empty';
  console.log(scaffold(spec, arm, dir, source));
}
