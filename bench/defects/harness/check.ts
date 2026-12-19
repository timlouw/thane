/**
 * An arm's compiler feedback, as its agent runs it with `./check`.
 *
 *   react  tsc --noEmit (strict) and ESLint with eslint-plugin-react-hooks' recommended rules
 *   solid  tsc --noEmit (strict) and ESLint with eslint-plugin-solid's Solid 2 rules
 *   rx     the ReactiveScript compiler's checker, on the whole program from src/main.rx
 *   thane  thane check: TypeScript (strict), and the Thane compiler's rules and template checks
 *   angular  ngc --noEmit, the Angular compiler on the project's tsconfig.app.json (TypeScript strict, templates
 *          type-checked: `strictTemplates` is on by default), and ESLint with angular-eslint's recommended rules
 *          for TypeScript and for templates
 *
 * Usage: bun bench/defects/harness/check.ts <dir>
 */
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { toolchain } from './arms.ts';
import { armOf, linkPackages, run } from './build.ts';

export interface Checked {
  ok: boolean;
  out: string;
}

interface RxDiagnostic {
  file: string;
  code: string;
  msg: string;
  line: number;
}

const checkRx = async (dir: string): Promise<Checked> => {
  const compiler = (await import(pathToFileURL(Bun.resolveSync('@reactivescript/compiler', toolchain('rx'))).href)) as {
    app(entry: string, target?: string, moduleName?: string, spa?: boolean): string;
  };
  let answer: { diagnostics?: RxDiagnostic[]; error?: string };
  try {
    answer = JSON.parse(compiler.app(join(dir, 'src', 'main.rx'), 'dom', undefined, true));
  } catch (thrown) {
    return { ok: false, out: String((thrown as Error).message ?? thrown) };
  }
  // what the compiler answers when it has no program to check (no src/main.rx)
  if (answer.error !== undefined) return { ok: false, out: answer.error };
  const found = answer.diagnostics ?? [];
  if (found.length === 0) return { ok: true, out: 'ok' };
  const at = (d: RxDiagnostic): string =>
    `${d.file.replace(/\\/g, '/').replace(`${dir.replace(/\\/g, '/')}/`, '')}:${d.line}`;
  return { ok: false, out: found.map((d) => `${at(d)}  ${d.code}  ${d.msg}`).join('\n') };
};

export async function check(dirArg: string): Promise<Checked> {
  const dir = resolve(dirArg);
  const arm = armOf(dir);
  linkPackages(dir, arm);
  if (arm === 'rx') return checkRx(dir);
  const packages = join(toolchain(arm), 'node_modules');
  if (arm === 'thane') {
    const checked = run(
      [process.execPath, join(packages, 'thane', 'dist', 'compiler', 'cli', 'thane.js'), 'check'],
      dir,
    );
    return { ok: checked.ok, out: checked.out.trim() || 'ok' };
  }
  const tsc =
    arm === 'angular'
      ? run(
          [
            process.execPath,
            join(packages, '@angular', 'compiler-cli', 'bundles', 'src', 'bin', 'ngc.js'),
            '-p',
            'tsconfig.app.json',
            '--noEmit',
          ],
          dir,
        )
      : run([process.execPath, join(packages, 'typescript', 'bin', 'tsc'), '--noEmit', '-p', '.'], dir);
  const lint = run(
    [
      process.execPath,
      join(packages, 'eslint', 'bin', 'eslint.js'),
      '--no-warn-ignored',
      '-c',
      join(toolchain(arm), 'eslint.config.mjs'),
      'src',
    ],
    dir,
  );
  // ngc colours its report whatever it writes to: the colours go, as tsc and ESLint leave them out of a pipe
  const compiled = tsc.out.replace(/\x1b\[[0-9;]*m/g, '');
  return { ok: tsc.ok && lint.ok, out: `${compiled}${lint.out}`.trim() || 'ok' };
}

if (import.meta.main) {
  const dir = process.argv[2];
  if (dir === undefined) throw new Error('usage: check.ts <dir>');
  const checked = await check(dir);
  console.log(checked.out);
  process.exit(checked.ok ? 0 : 1);
}
