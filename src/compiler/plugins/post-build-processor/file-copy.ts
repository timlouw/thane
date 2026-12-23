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

/**
 * Debounce timer map for filesystem watcher events.
 * Cleaned up on process exit to avoid resource leaks in watch mode.
 */
const debounceTimers = new Map<string, ReturnType<typeof setTimeout>>();
const DEBOUNCE_MS = 100;

/** Clear all pending debounce timers — called on process exit. */
export function clearAllDebounceTimers(): void {
  for (const timer of debounceTimers.values()) {
    clearTimeout(timer);
  }
  debounceTimers.clear();
}

export const watchAndRecursivelyCopyAssetsIntoDist = (
  src: string,
  dest: string,
  onUpdate?: () => void,
  skip?: CopySkip,
  within: string = src,
): WatchCleanup => {
  if (!fs.existsSync(src)) {
    return () => {};
  }

  void recursivelyCopyAssetsIntoDist(src, dest, skip, within);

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

  const watcher = fs.watch(src, { recursive: true }, (_eventType: string, filename: string | null) => {
    if (!filename) return;

    // Debounce rapid saves to avoid redundant rebuilds
    const existingTimer = debounceTimers.get(filename);
    if (existingTimer) {
      clearTimeout(existingTimer);
    }

    debounceTimers.set(
      filename,
      setTimeout(() => {
        debounceTimers.delete(filename);
        pending = pending.then(() => sync(filename));
      }, DEBOUNCE_MS),
    );
  });

  return () => {
    watcher.close();
  };
};

/**
 * Watch a single file for changes with debouncing
 */
export const watchFileForChanges = (filePath: string, onChange: () => void): WatchCleanup => {
  if (!fs.existsSync(filePath)) {
    return () => {};
  }

  let debounceTimer: ReturnType<typeof setTimeout> | null = null;

  const watcher = fs.watch(filePath, (eventType: string) => {
    if (eventType !== 'change') return;

    if (debounceTimer) {
      clearTimeout(debounceTimer);
    }

    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      onChange();
    }, DEBOUNCE_MS);
  });

  return () => {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    watcher.close();
  };
};
