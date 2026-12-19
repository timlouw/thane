/**
 * Runs a Thane CLI command in every app folder that owns a tsconfig.json:
 * the e2e apps (the meta app, the hot update app and the three prerender apps are projects of their own), the
 * benchmark harness, the benchmark example and the Thane store example.
 *
 * `types` runs once in each folder. `check` runs once for each app of a folder, from that app's entry: the type
 * check covers the whole folder every time, and the lint rules and the template compiler the files of that app.
 *
 * Usage: bun scripts/apps.ts <types|check>
 */
import { $ } from 'bun';
import { resolve } from 'node:path';

const command = process.argv[2];
if (command !== 'types' && command !== 'check') {
  console.error('Usage: bun scripts/apps.ts <types|check>');
  process.exit(1);
}

const repoRoot = resolve(import.meta.dir, '..');
const cli = resolve(repoRoot, 'src/compiler/cli/thane.ts');
/** Each folder with the entry of every app it holds */
const apps: [folder: string, entries: string[]][] = [
  [
    'e2e',
    [
      './contract-app/main.ts',
      './router-app/main.ts',
      './cart-app/main.ts',
      './hardening-app/main.ts',
      './findings-app/main.ts',
      './scenarios-app/main.ts',
      './browser-error-app/main.ts',
    ],
  ],
  ['e2e/meta-app', ['./main.ts']],
  ['e2e/hot-app', ['./main.ts']],
  ['e2e/prerender-app', ['./main.ts']],
  ['e2e/prerender-single-app', ['./main.ts']],
  ['e2e/prerender-routes-app', ['./main.ts']],
  ['bench', ['./app/main.ts', './app-nested/main.ts']],
  ['example-apps/benchmark', ['./main.ts']],
  ['example-apps/store/thane', ['./src/main.ts']],
];

for (const [app, entries] of apps) {
  const cwd = resolve(repoRoot, app);
  if (command === 'types') {
    console.log(`\n[types] ${app}`);
    await $`bun ${cli} types`.cwd(cwd);
    continue;
  }
  for (const entry of entries) {
    console.log(`\n[check] ${app} ${entry}`);
    await $`bun ${cli} check --entry ${entry}`.cwd(cwd);
  }
}
