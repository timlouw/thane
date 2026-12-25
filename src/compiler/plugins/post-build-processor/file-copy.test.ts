/**
 * Characterisation of asset copying and the asset watcher.
 *
 * The watcher runs for real on a temporary folder: edits arrive as `change` events, created,
 * moved-in and deleted entries as `rename` events. Each step waits (polling) for the output
 * folder to reach the expected state.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mirrorChanges, recursivelyCopyAssetsIntoDist, watchFileForChanges } from './file-copy.js';

let root = '';

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'thane-file-copy-'));
});

/** Whether this machine lets a test make a link to a file: Windows does only with a privilege, or in developer mode */
const canLinkFiles = ((): boolean => {
  const dir = mkdtempSync(join(tmpdir(), 'thane-link-probe-'));
  try {
    writeFileSync(join(dir, 'target'), '');
    symlinkSync(join(dir, 'target'), join(dir, 'link'), 'file');
    return true;
  } catch {
    return false;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
})();

afterAll(() => {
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
    expect(await recursivelyCopyAssetsIntoDist(join(root, 'no-such-folder'), dest)).toEqual([]);
    expect(existsSync(dest)).toBe(true);
  });

  /** A copy with the warnings it prints held back */
  const copyQuietly = async (src: string, dest: string, within?: string): Promise<string[]> => {
    const warn = console.warn;
    console.warn = () => {};
    try {
      return await recursivelyCopyAssetsIntoDist(src, dest, undefined, within);
    } finally {
      console.warn = warn;
    }
  };

  test('an entry that cannot be copied is reported, and the entries after it still arrive', async () => {
    const src = join(root, 'broken-src');
    const dest = join(root, 'broken-dest');
    mkdirSync(join(src, 'sub'), { recursive: true });
    writeFileSync(join(src, '_headers'), 'headers');
    writeFileSync(join(src, 'sub', 'a.txt'), 'a');
    writeFileSync(join(src, 'z.txt'), 'z');
    // A junction on Windows, which needs no privilege: a link to a folder, and a link to nothing
    symlinkSync(join(src, 'sub'), join(src, 'm-folder-link'), 'junction');
    symlinkSync(join(root, 'never-made'), join(src, 'n-broken-link'), 'junction');

    const problems = await copyQuietly(src, dest);

    expect(read(join(dest, '_headers'))).toBe('headers');
    expect(read(join(dest, 'sub', 'a.txt'))).toBe('a');
    expect(read(join(dest, 'z.txt'))).toBe('z');
    expect(existsSync(join(dest, 'm-folder-link'))).toBe(false);
    // By name: a folder is read in the order the file system gives, which is not the alphabet's everywhere
    const byName = [...problems].sort();
    expect(byName).toHaveLength(2);
    expect(byName[0]).toContain('m-folder-link was not copied: it is a link to a folder');
    expect(byName[1]).toContain('n-broken-link was not copied');
  });

  test('a copied folder that a link leads out of the project is not copied, and one the user names there is', async () => {
    const project = join(root, 'public-link-project');
    const elsewhere = join(root, 'public-elsewhere');
    mkdirSync(project, { recursive: true });
    mkdirSync(elsewhere, { recursive: true });
    writeFileSync(join(elsewhere, 'private.txt'), 'not the project’s');
    symlinkSync(elsewhere, join(project, 'public'), 'junction');

    const problems = await copyQuietly(join(project, 'public'), join(root, 'public-link-dest'), project);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('through a link, which is outside');
    expect(existsSync(join(root, 'public-link-dest', 'private.txt'))).toBe(false);

    expect(await copyQuietly(elsewhere, join(root, 'public-named-dest'), project)).toEqual([]);
    expect(read(join(root, 'public-named-dest', 'private.txt'))).toBe('not the project’s');
  });

  test.skipIf(!canLinkFiles)('a link to a file outside the project is not copied; one inside it is', async () => {
    const project = join(root, 'link-project');
    const src = join(project, 'public');
    const dest = join(root, 'link-dest');
    mkdirSync(join(project, 'shared'), { recursive: true });
    mkdirSync(src, { recursive: true });
    writeFileSync(join(root, 'outside.txt'), 'not the project’s');
    writeFileSync(join(project, 'shared', 'font.woff2'), 'font');
    writeFileSync(join(src, 'plain.txt'), 'plain');
    symlinkSync(join(root, 'outside.txt'), join(src, 'leak.txt'), 'file');
    symlinkSync(join(project, 'shared', 'font.woff2'), join(src, 'font.woff2'), 'file');

    const problems = await copyQuietly(src, dest, project);

    expect(read(join(dest, 'plain.txt'))).toBe('plain');
    expect(read(join(dest, 'font.woff2'))).toBe('font');
    expect(existsSync(join(dest, 'leak.txt'))).toBe(false);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('leak.txt was not copied: it is a link to');
    // Without a project, the copied folder is where a link has to stay
    expect(await copyQuietly(src, join(root, 'link-dest-2'))).toHaveLength(2);
  });
});

describe('mirrorChanges', () => {
  test('mirrors edits, additions, moves and deletions', async () => {
    const src = join(root, 'watch-src');
    const dest = join(root, 'watch-dest');
    const staging = join(root, 'watch-staging');
    mkdirSync(join(src, 'sub'), { recursive: true });
    mkdirSync(join(staging, 'moved', 'deep'), { recursive: true });
    writeFileSync(join(src, 'a.txt'), 'a1');
    writeFileSync(join(src, 'sub', 'b.txt'), 'b1');
    writeFileSync(join(staging, 'moved', 'deep', 'm.txt'), 'm1');

    let updates = 0;
    await recursivelyCopyAssetsIntoDist(src, dest);
    const cleanup = mirrorChanges(src, dest, () => updates++);
    try {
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

  test('two watched folders with a file of one name each copy their own', async () => {
    const folders = ['public', 'assets'].map((name) => ({
      src: join(root, 'two', name),
      dest: join(root, 'two-dest', name),
    }));
    for (const { src, dest } of folders) for (const dir of [src, dest]) mkdirSync(dir, { recursive: true });
    const cleanups = folders.map(({ src, dest }) => mirrorChanges(src, dest));
    try {
      for (const { src } of folders) writeFileSync(join(src, 'logo.svg'), src);
      for (const { src, dest } of folders) await waitFor(`${src} copied`, () => read(join(dest, 'logo.svg')) === src);
    } finally {
      for (const cleanup of cleanups) cleanup();
    }
  });

  test('a watch that has ended copies nothing more, not even what it was waiting on', async () => {
    const [src, dest] = [join(root, 'ended'), join(root, 'ended-dest')];
    for (const dir of [src, dest]) mkdirSync(dir);
    const cleanup = mirrorChanges(src, dest);
    writeFileSync(join(src, 'late.txt'), 'late');
    await Bun.sleep(30);
    cleanup();
    await Bun.sleep(200);
    expect(existsSync(join(dest, 'late.txt'))).toBe(false);
  });
});

describe('watchFileForChanges', () => {
  test('a file that another is put in the place of stays watched', async () => {
    const [file, next] = [join(root, 'replaced.html'), join(root, 'replaced.html.tmp')];
    writeFileSync(file, '<p>1</p>');
    let calls = 0;
    const cleanup = watchFileForChanges(file, () => calls++);
    try {
      for (const count of [1, 2]) {
        writeFileSync(next, `<p>${count + 1}</p>`);
        renameSync(next, file);
        await waitFor(`change ${count}`, () => calls === count);
      }
    } finally {
      cleanup();
    }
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
