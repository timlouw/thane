/**
 * Characterisation of asset copying and the asset watcher.
 *
 * The watcher runs for real on a temporary folder: edits arrive as `change` events, created,
 * moved-in and deleted entries as `rename` events. Each step waits (polling) for the output
 * folder to reach the expected state.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  clearAllDebounceTimers,
  recursivelyCopyAssetsIntoDist,
  watchAndRecursivelyCopyAssetsIntoDist,
  watchFileForChanges,
} from './file-copy.js';

let root = '';

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'thane-file-copy-'));
});

afterAll(() => {
  clearAllDebounceTimers();
  rmSync(root, { recursive: true, force: true });
});

const waitFor = async (what: string, condition: () => boolean, timeoutMs = 3000): Promise<void> => {
  const end = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > end) throw new Error(`timed out waiting for: ${what}`);
    await Bun.sleep(20);
  }
};

/** A file's text, or null while it is not there or the copy still holds it (Windows refuses to open it: EBUSY) */
const read = (file: string): string | null => {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return null;
  }
};

describe('recursivelyCopyAssetsIntoDist', () => {
  test('copies files and nested folders', async () => {
    const src = join(root, 'copy-src');
    const dest = join(root, 'copy-dest');
    mkdirSync(join(src, 'img', 'icons'), { recursive: true });
    writeFileSync(join(src, 'a.txt'), 'a');
    writeFileSync(join(src, 'img', 'icons', 'b.svg'), '<svg/>');

    await recursivelyCopyAssetsIntoDist(src, dest);

    expect(read(join(dest, 'a.txt'))).toBe('a');
    expect(read(join(dest, 'img', 'icons', 'b.svg'))).toBe('<svg/>');
  });

  test('a skipped path is left out, at any depth, with its folder contents', async () => {
    const src = join(root, 'skip-src');
    const dest = join(root, 'skip-dest');
    mkdirSync(join(src, 'docs', 'drafts'), { recursive: true });
    writeFileSync(join(src, 'index.html'), 'public');
    writeFileSync(join(src, 'robots.txt'), 'robots');
    writeFileSync(join(src, 'docs', 'index.html'), 'docs');
    writeFileSync(join(src, 'docs', 'drafts', 'a.txt'), 'draft');
    const seen: string[] = [];
    const skip = (relativePath: string) => {
      seen.push(relativePath);
      return relativePath === 'index.html' || relativePath === 'docs/drafts';
    };

    await recursivelyCopyAssetsIntoDist(src, dest, skip);

    expect(read(join(dest, 'index.html'))).toBeNull();
    expect(read(join(dest, 'robots.txt'))).toBe('robots');
    expect(read(join(dest, 'docs', 'index.html'))).toBe('docs');
    expect(existsSync(join(dest, 'docs', 'drafts'))).toBe(false);
    expect(seen.sort()).toEqual(['docs', 'docs/drafts', 'docs/index.html', 'index.html', 'robots.txt']);
  });

  test('a missing source folder creates the destination and does not throw', async () => {
    const dest = join(root, 'missing-dest');
    await recursivelyCopyAssetsIntoDist(join(root, 'no-such-folder'), dest);
    expect(existsSync(dest)).toBe(true);
  });
});

describe('watchAndRecursivelyCopyAssetsIntoDist', () => {
  test('a missing source folder is not watched', () => {
    const cleanup = watchAndRecursivelyCopyAssetsIntoDist(join(root, 'nothing'), join(root, 'nothing-dest'));
    cleanup();
    expect(existsSync(join(root, 'nothing-dest'))).toBe(false);
  });

  test('copies at start, then mirrors edits, additions, moves and deletions', async () => {
    const src = join(root, 'watch-src');
    const dest = join(root, 'watch-dest');
    const staging = join(root, 'watch-staging');
    mkdirSync(join(src, 'sub'), { recursive: true });
    mkdirSync(join(staging, 'moved', 'deep'), { recursive: true });
    writeFileSync(join(src, 'a.txt'), 'a1');
    writeFileSync(join(src, 'sub', 'b.txt'), 'b1');
    writeFileSync(join(staging, 'moved', 'deep', 'm.txt'), 'm1');

    let updates = 0;
    const cleanup = watchAndRecursivelyCopyAssetsIntoDist(src, dest, () => updates++);
    try {
      // The initial copy
      await waitFor(
        'initial copy',
        () => read(join(dest, 'a.txt')) === 'a1' && read(join(dest, 'sub', 'b.txt')) === 'b1',
      );

      // An edit (change event)
      writeFileSync(join(src, 'a.txt'), 'a2');
      await waitFor('edited file copied', () => read(join(dest, 'a.txt')) === 'a2');
      await waitFor('onUpdate after the edit', () => updates > 0);

      // A new file, and an edit inside a folder
      writeFileSync(join(src, 'c.txt'), 'c1');
      writeFileSync(join(src, 'sub', 'b.txt'), 'b2');
      await waitFor('new file copied', () => read(join(dest, 'c.txt')) === 'c1');
      await waitFor('nested edit copied', () => read(join(dest, 'sub', 'b.txt')) === 'b2');

      // A folder moved in (rename event): copied recursively
      renameSync(join(staging, 'moved'), join(src, 'moved'));
      await waitFor('moved-in folder copied', () => read(join(dest, 'moved', 'deep', 'm.txt')) === 'm1');

      // A deleted file (rename event) is removed from the output
      rmSync(join(src, 'c.txt'));
      await waitFor('deleted file removed', () => !existsSync(join(dest, 'c.txt')));

      // A folder moved out (rename event) is removed with its contents
      renameSync(join(src, 'moved'), join(staging, 'moved-out'));
      await waitFor('moved-out folder removed', () => !existsSync(join(dest, 'moved')));

      // A deleted folder is removed with its files, whatever order its events arrive in (Windows can
      // report a `change` for the folder after its `rename`)
      rmSync(join(src, 'sub'), { recursive: true });
      await waitFor('deleted folder removed', () => !existsSync(join(dest, 'sub')));

      // Nothing else was touched
      expect(read(join(dest, 'a.txt'))).toBe('a2');
    } finally {
      cleanup();
    }
  }, 20000);
});

describe('watchFileForChanges', () => {
  test('a missing file is not watched', () => {
    let calls = 0;
    const cleanup = watchFileForChanges(join(root, 'no-such.html'), () => calls++);
    cleanup();
    expect(calls).toBe(0);
  });

  test('rapid edits call onChange once, after the debounce', async () => {
    const file = join(root, 'index.html');
    writeFileSync(file, '<p>1</p>');
    let calls = 0;
    const cleanup = watchFileForChanges(file, () => calls++);
    try {
      writeFileSync(file, '<p>2</p>');
      writeFileSync(file, '<p>3</p>');
      writeFileSync(file, '<p>4</p>');
      await waitFor('onChange', () => calls > 0);
      await Bun.sleep(300);
      expect(calls).toBe(1);
    } finally {
      cleanup();
    }
  });
});
