/**
 * The output folder: what it may not be, and when a build empties it.
 *
 * A build empties its output folder before it writes, so the folder has to be the build's own. It is refused when
 * it is, or holds, the project, the folder the command runs in, the entry, the HTML file, the assets or public
 * folder, or the user's home folder. And a folder outside the project, or one that a link leads out of it, is
 * emptied only on the command line's word (`--empty-out-dir`): a config file that came with a repository cannot
 * name a folder elsewhere to empty.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { BuildConfig } from './types.js';
import { isInside, realPathOf } from '../utils/index.js';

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
  const outDir = realPathOf(config.outDir);
  const found = held.find(
    ([, where]) => where !== undefined && (isInside(config.outDir, where) || isInside(outDir, realPathOf(where))),
  );
  return found
    ? `The output folder '${config.outDir}' holds ${found[0]}, and a build empties its output folder. ` +
        'Give --out a folder of its own, such as ./dist.'
    : null;
};

/** Whether `outDir` is the build's to empty without being asked on the command line: inside the project, and no link */
export const ownsOutDir = (outDir: string, projectRoot: string, cwd: string = process.cwd()): boolean => {
  if (fs.lstatSync(path.resolve(outDir), { throwIfNoEntry: false })?.isSymbolicLink()) return false;
  // Where it is written and where it is: the project itself may be reached through a link
  return [projectRoot, cwd].some(
    (folder) => isInside(folder, outDir) && isInside(realPathOf(folder), realPathOf(outDir)),
  );
};

/**
 * A link in an output folder that was not emptied, when it stands for a file outside the folder, or for one that is
 * not there: a build that writes a file of that name would write it somewhere else. A link to a folder (`uploads`)
 * may be the user's own, and is refused only where a build writes into it (`refuseLinks`).
 */
export const fileLinkOutOf = async (outDir: string): Promise<string | undefined> => {
  const root = realPathOf(outDir);
  for (const entry of await fs.promises.readdir(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isSymbolicLink()) continue;
    const link = path.join(entry.parentPath, entry.name);
    const target = fs.statSync(link, { throwIfNoEntry: false });
    if (!target || (!target.isDirectory() && !isInside(root, realPathOf(link)))) return link;
  }
  return undefined;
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
