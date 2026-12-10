/**
 * Installs each arm's packages in `toolchains/<arm>`, once. The versions are pinned in each arm's package.json.
 * The Thane arm is this working tree's Thane as npm would deliver it: the built `dist`, packed, and installed
 * from the tarball, so an agent sees the files a published package has and no others. Svelte's packages are
 * installed beside the arms, for the counter that `sizes.ts` measures.
 *
 * Usage: bun bench/defects/harness/setup.ts [arm… | svelte]     (after `bun run build`, for the Thane arm)
 */
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { ARMS, type Arm, REPO, SVELTE, isArm, toolchain } from './arms.ts';

const sh = (cmd: string[], cwd: string): void => {
  const done = Bun.spawnSync(cmd, { cwd, stdout: 'inherit', stderr: 'inherit' });
  if (done.exitCode !== 0) throw new Error(`${cmd.join(' ')} failed in ${cwd}`);
};

const named = process.argv.slice(2);
const arms: Arm[] = named.length > 0 ? named.filter(isArm) : ARMS;
for (const arm of arms) {
  const dir = toolchain(arm);
  console.log(`\n== ${arm}`);
  if (arm === 'thane') {
    if (!existsSync(join(REPO, 'dist', 'compiler', 'cli', 'thane.js'))) {
      throw new Error('Thane is not built: run `bun run build` first');
    }
    sh([process.execPath, 'pm', 'pack', '--filename', join(dir, 'thane.tgz')], REPO);
    // the tarball's name stays the same while its content changes: install it afresh
    rmSync(join(dir, 'bun.lock'), { force: true });
    rmSync(join(dir, 'node_modules', 'thane'), { recursive: true, force: true });
  }
  sh([process.execPath, 'install'], dir);
}
if (named.length === 0 || named.includes('svelte')) {
  console.log('\n== svelte');
  sh([process.execPath, 'install'], SVELTE);
}
