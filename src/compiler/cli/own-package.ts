/**
 * What the installed `thane` says of itself in its package.json: its version, and the Bun it runs on.
 *
 * A build is Bun's work as much as Thane's: Bun parses, bundles, splits and minifies what the compiler emits. So
 * each version of Thane is released for one version of Bun, the one its tests and its measurements ran on, which
 * is `engines.bun` in its package.json. A command that builds starts on no other.
 *
 * This module imports nothing but Node's own modules: the CLI loads it under Node too, to say that it needs Bun.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The root of the installed package: this file is three folders below it, in `dist` as in `src` */
export const packageRoot = (): string => join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

const ownPackage = (): { version: string; engines: { bun: string } } =>
  JSON.parse(readFileSync(join(packageRoot(), 'package.json'), 'utf8'));

export const thaneVersion = (): string => ownPackage().version;

/** The one version of Bun this Thane builds with */
export const bunVersion = (): string => ownPackage().engines.bun;

/** Why a build cannot start on the Bun that runs (`undefined` under Node), or null when it is the one it needs */
export const bunProblem = (running: string | undefined): string | null => {
  const needed = bunVersion();
  if (running === needed) return null;
  const newer = running !== undefined && Bun.semver.order(running, needed) > 0;
  return [
    `Thane ${thaneVersion()} builds with Bun ${needed}, and this is ${running ? `Bun ${running}` : 'not Bun'}.`,
    '',
    `  Install Bun ${needed}:`,
    `    curl -fsSL https://bun.sh/install | bash -s "bun-v${needed}"   (macOS, Linux)`,
    `    iex "& {$(irm https://bun.sh/install.ps1)} -Version ${needed}"   (Windows, in PowerShell)`,
    ...(newer ? ['', `  Or take the Thane that is released for Bun ${running}: bun update --latest thane`] : []),
  ].join('\n');
};
