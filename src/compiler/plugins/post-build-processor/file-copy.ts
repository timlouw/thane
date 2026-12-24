/**
 * Post-Build Processor — File copying utilities
 */

import fs from 'node:fs';
import path from 'node:path';
import { isInside, logger, realPathOf, refuseLinks } from '../../utils/index.js';

type WatchCleanup = () => void;

/** A path to leave out of a copy, relative to the copied folder, with `/` separators. */
export type CopySkip = (relativePath: string) => boolean;

/**
 * Copy a link as the file it names, when that file is inside `within`. A link out of the project would publish
 * a file the project does not hold, and a link to a folder can name a folder above itself.
 */
const copyLink = async (srcPath: string, destPath: string, within: string): Promise<void> => {
  const target = await fs.promises.realpath(srcPath);
  if (!isInside(await fs.promises.realpath(within), target)) {
    throw new Error(`it is a link to ${target}, which is outside ${within}`);
  }
  if ((await fs.promises.stat(target)).isDirectory()) throw new Error('it is a link to a folder');
  await fs.promises.copyFile(target, destPath);
};

/** A file that was not copied is said once, where the build's other warnings are, and the copy goes on */
const notCopied = (srcPath: string, error: unknown): string => {
  const problem = `${srcPath} was not copied: ${error instanceof Error ? error.message : error}`;
  logger.warn('file-copy', problem);
  return problem;
};

/**
 * Copy what `src` holds into `dest`. Gives the files it could not copy, each one printed as a warning: one
 * file that fails does not stop the others. `within` is the folder a link's target has to be in, the project;
 * without one, the copied folder.
 */
export const recursivelyCopyAssetsIntoDist = async (
  src: string,
  dest: string,
  skip?: CopySkip,
  within: string = src,
  relativeDir = '',
): Promise<string[]> => {
  const problems: string[] = [];
  await fs.promises.mkdir(path.resolve(dest), { recursive: true });

  // The copied folder itself, when a link leads it out of the project. A folder that is written as one outside the
  // project (`--public ../shared`) is what the user asked for
  if (!relativeDir && isInside(within, src) && !isInside(realPathOf(within), realPathOf(src))) {
    return [notCopied(src, new Error(`it is ${realPathOf(src)} through a link, which is outside ${within}`))];
  }

  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(src, { withFileTypes: true });
  } catch (error) {
    // A folder that is not there has nothing to copy: the default assets folder of an app without assets
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return problems;
    return [notCopied(src, error)];
  }

  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    const relativePath = relativeDir + entry.name;
    if (skip?.(relativePath)) continue;

    try {
      if (entry.isDirectory()) {
        refuseLinks(dest, destPath);
        problems.push(...(await recursivelyCopyAssetsIntoDist(srcPath, destPath, skip, within, relativePath + '/')));
      } else if (entry.isSymbolicLink()) {
        await copyLink(srcPath, destPath, within);
      } else {
        await fs.promises.copyFile(srcPath, destPath);
      }
    } catch (error) {
      problems.push(notCopied(srcPath, error));
    }
  }
  return problems;
};

const DEBOUNCE_MS = 100;

/** Calls `changed` with the path of what changes in `dir`, once it is still: a save is several events */
const watchFolder = (dir: string, recursive: boolean, changed: (name: string) => void): WatchCleanup => {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const watcher = fs.watch(dir, { recursive }, (_event: string, name: string | null) => {
    if (!name) return;
    clearTimeout(timers.get(name));
    timers.set(
      name,
      setTimeout(() => {
        timers.delete(name);
        changed(name);
      }, DEBOUNCE_MS),
    );
  });
  // The folder itself went, or the system stopped its events
  watcher.on('error', (error) => logger.verbose(`[file-copy] ${dir} is watched no more: ${error}`));
  return () => {
    watcher.close();
    for (const timer of timers.values()) clearTimeout(timer);
  };
};

/** Copies what changes in `src` into `dest`, and removes there what is removed. What `src` holds is not copied */
export const mirrorChanges = (
  src: string,
  dest: string,
  onUpdate?: () => void,
  skip?: CopySkip,
  within: string = src,
): WatchCleanup => {
  // One path is synchronised at a time, in the order its debounce ends: a deleted folder and a file
  // inside it are reported together, and removing both at once can fail on Windows
  let pending: Promise<void> = Promise.resolve();

  const sync = async (filename: string): Promise<void> => {
    const relativePath = filename.split(path.sep).join('/');
    if (skip?.(relativePath)) return;
    const srcPath = path.join(src, filename);
    const destPath = path.join(dest, filename);
    try {
      refuseLinks(dest, destPath);
      // A path that has gone is removed from the output, whichever event came last: the debounce
      // keeps one, and Windows can report a deleted folder's `change` after its `rename`
      const stat = await fs.promises.lstat(srcPath).catch(() => null);
      if (stat?.isDirectory()) {
        await recursivelyCopyAssetsIntoDist(srcPath, destPath, skip, within, relativePath + '/');
      } else if (stat?.isSymbolicLink()) {
        await copyLink(srcPath, destPath, within).catch((error: unknown) => notCopied(srcPath, error));
      } else if (stat) {
        await fs.promises.copyFile(srcPath, destPath);
      } else {
        // Windows can hold a just-deleted entry for a moment (EBUSY, ENOTEMPTY, EPERM)
        await fs.promises.rm(destPath, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 });
      }
      onUpdate?.();
    } catch (error) {
      // Race conditions during rapid file changes
      logger.verbose(`[file-copy] Watcher error for ${filename}: ${error instanceof Error ? error.message : error}`);
    }
  };

  return watchFolder(src, true, (filename) => void (pending = pending.then(() => sync(filename))));
};

/**
 * Watches one file, by its folder: an editor that saves a file by putting another in its place ends a watch of the
 * file itself.
 */
export const watchFileForChanges = (filePath: string, onChange: () => void): WatchCleanup =>
  watchFolder(path.dirname(path.resolve(filePath)), false, (name) => {
    if (name === path.basename(filePath) && fs.existsSync(filePath)) onChange();
  });
