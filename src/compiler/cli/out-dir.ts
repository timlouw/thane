/**
 * The output folder: what it may not be, and when a build empties it.
 *
 * A build empties its output folder before it writes, so the folder has to be the build's own. It is refused when
 * it is, or holds, the project, the folder the command runs in, the entry, the HTML file, the assets or public
 * folder, or the user's home folder. And a folder outside the project, or one that is a link, is emptied only on
 * the command line's word (`--empty-out-dir`): a config file that came with a repository cannot name a folder
 * elsewhere to empty.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { BuildConfig } from './types.js';
import { isInside } from '../utils/index.js';

type Sources = Pick<BuildConfig, 'outDir' | 'entryPoints' | 'inputHTMLFilePath' | 'assetsInputDir' | 'publicInputDir'>;

/** Why `config.outDir` cannot be the output folder, or null when it can */
export const outDirProblem = (config: Sources, projectRoot: string, cwd: string = process.cwd()): string | null => {
  const held: [what: string, where: string | undefined][] = [
    ['the project', projectRoot],
    ['the folder the command runs in', cwd],
    ...config.entryPoints.map((entry): [string, string] => ['the entry file', entry]),
    ['the HTML file', config.inputHTMLFilePath],
    ['the assets folder', config.assetsInputDir],
    ['the public folder', config.publicInputDir],
    ['your home folder', os.homedir()],
  ];
  const found = held.find(([, where]) => where !== undefined && isInside(config.outDir, where));
  return found
    ? `The output folder '${config.outDir}' holds ${found[0]}, and a build empties its output folder. ` +
        'Give --out a folder of its own, such as ./dist.'
    : null;
};

/** Whether `outDir` is the build's to empty without being asked on the command line: inside the project, and no link */
export const ownsOutDir = (outDir: string, projectRoot: string, cwd: string = process.cwd()): boolean => {
  const resolved = path.resolve(outDir);
  if (!isInside(projectRoot, resolved) && !isInside(cwd, resolved)) return false;
  return !fs.lstatSync(resolved, { throwIfNoEntry: false })?.isSymbolicLink();
};

/** Remove what `dir` holds and keep the folder: a server and a terminal may have it open */
export const emptyFolder = async (dir: string): Promise<void> => {
  // Resolved: Bun 1.4.x on Windows fails a recursive rm of a path that starts with "./"
  const resolved = path.resolve(dir);
  for (const name of await fs.promises.readdir(resolved)) {
    // Windows can hold a just-written entry for a moment (EBUSY, ENOTEMPTY, EPERM)
    await fs.promises.rm(path.join(resolved, name), { recursive: true, force: true, maxRetries: 5, retryDelay: 20 });
  }
};
