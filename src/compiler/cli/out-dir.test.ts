/**
 * The output folder: which folders a build refuses as one, and which it empties.
 *
 * A build empties its output folder, so `--out .` once removed the project. Every build here runs in a
 * throwaway project, and the folders outside it are made for the test in the system's temp folder.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { runBuild } from './build.js';
import { outDirProblem, ownsOutDir } from './out-dir.js';
import {
  createTempProject,
  createTestBuildConfig,
  removeTempProject,
  type TempProject,
} from '../testing/build-project.js';

let project: TempProject;
let outside = '';

beforeAll(async () => {
  project = await createTempProject(`console.log('built');\n`, { 'public/robots.txt': 'robots' });
  outside = mkdtempSync(join(tmpdir(), 'thane-out-dir-'));
});

afterAll(async () => {
  await removeTempProject(project);
  rmSync(outside, { recursive: true, force: true });
});

/** A build of the project into `outDir`, with the console's lines held back */
const build = async (outDir: string, overrides: Parameters<typeof createTestBuildConfig>[1] = {}): Promise<void> => {
  const { info, warn, error } = console;
  console.info = console.warn = console.error = () => {};
  try {
    await runBuild(
      createTestBuildConfig(project, {
        outDir,
        outputHTMLFilePath: join(outDir, 'index.html'),
        publicInputDir: join(project.root, 'public'),
        ...overrides,
      }),
    );
  } finally {
    Object.assign(console, { info, warn, error });
  }
};

describe('outDirProblem', () => {
  const root = join(tmpdir(), 'thane-project');
  const sources = (outDir: string) => ({
    outDir,
    entryPoints: [join(root, 'src', 'main.ts')],
    inputHTMLFilePath: join(root, 'index.html'),
    assetsInputDir: join(root, 'src', 'assets'),
    publicInputDir: join(root, 'public'),
  });
  const problem = (outDir: string) => outDirProblem(sources(outDir), root, root);

  test('a folder of its own is accepted, inside the project or beside it', () => {
    expect(problem(join(root, 'dist'))).toBeNull();
    expect(problem(join(root, 'build', 'site'))).toBeNull();
    expect(problem(join(dirname(root), 'site-dist'))).toBeNull();
  });

  test('the project, and every folder that holds it, is refused', () => {
    expect(problem(root)).toContain('holds the project');
    expect(problem(dirname(root))).toContain('holds the project');
    expect(problem(join(root, 'dist', '..'))).toContain('holds the project');
  });

  test('a folder that holds a source of the build is refused, and the message says which', () => {
    expect(problem(join(root, 'src'))).toContain('holds the entry file');
    expect(problem(join(root, 'src', 'assets'))).toContain('holds the assets folder');
    expect(problem(join(root, 'public'))).toContain('holds the public folder');
    expect(
      outDirProblem(
        { ...sources(join(root, 'pages')), inputHTMLFilePath: join(root, 'pages', 'index.html') },
        root,
        root,
      ),
    ).toContain('holds the HTML file');
  });

  test('the folder the command runs in and the home folder are refused, wherever the project is', () => {
    const elsewhere = join(tmpdir(), 'thane-elsewhere');
    expect(outDirProblem(sources(elsewhere), root, join(elsewhere, 'sub'))).toContain('the folder the command runs in');
    expect(outDirProblem(sources(homedir()), root, root)).not.toBeNull();
  });

  test('the message says what to do', () => {
    expect(problem(root)).toContain('Give --out a folder of its own, such as ./dist.');
  });
});

describe('a build and its output folder', () => {
  test('the project as its own output folder is refused, and nothing is removed', async () => {
    await expect(build(project.root)).rejects.toThrow(/holds the project/);
    await expect(build(project.srcDir)).rejects.toThrow(/holds the entry file/);
    await expect(build(join(project.root, 'public'))).rejects.toThrow(/holds the public folder/);
    expect(existsSync(project.entryPath)).toBe(true);
    expect(existsSync(project.htmlPath)).toBe(true);
    expect(existsSync(join(project.root, 'tsconfig.json'))).toBe(true);
    expect(existsSync(join(project.root, 'public', 'robots.txt'))).toBe(true);
  });

  test('a folder inside the project is emptied, and stays the folder it was', async () => {
    mkdirSync(join(project.outDir, 'old'), { recursive: true });
    writeFileSync(join(project.outDir, 'old', 'stale.js'), 'stale');
    await build(project.outDir);
    expect(existsSync(join(project.outDir, 'old'))).toBe(false);
    expect(existsSync(join(project.outDir, 'index.html'))).toBe(true);
    expect(existsSync(join(project.outDir, 'robots.txt'))).toBe(true);
  });

  test('a folder outside the project is built into and not emptied', async () => {
    const outDir = join(outside, 'site');
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, 'keep.txt'), 'not the build’s');
    await build(outDir);
    expect(existsSync(join(outDir, 'keep.txt'))).toBe(true);
    expect(existsSync(join(outDir, 'index.html'))).toBe(true);
  });

  test('--empty-out-dir on the command line empties a folder outside the project', async () => {
    const outDir = join(outside, 'asked');
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, 'old.txt'), 'old');
    await build(outDir, { emptyOutside: true });
    expect(existsSync(join(outDir, 'old.txt'))).toBe(false);
    expect(existsSync(join(outDir, 'index.html'))).toBe(true);
  });

  test('an output folder that is a link is not emptied through the link', async () => {
    const target = join(outside, 'linked-to');
    mkdirSync(target, { recursive: true });
    writeFileSync(join(target, 'keep.txt'), 'elsewhere');
    const link = join(project.root, 'linked-dist');
    // A junction on Windows, which needs no privilege; a link to a folder elsewhere
    symlinkSync(target, link, 'junction');
    try {
      expect(ownsOutDir(link, project.root)).toBe(false);
      await build(link);
      expect(readdirSync(target)).toContain('keep.txt');
      expect(readdirSync(target)).toContain('index.html');
    } finally {
      rmSync(link, { recursive: false, force: true });
    }
  });

  test('a folder that a link on its way leads out of the project is not emptied either', async () => {
    const target = join(outside, 'linked-parent');
    mkdirSync(join(target, 'site'), { recursive: true });
    writeFileSync(join(target, 'site', 'keep.txt'), 'elsewhere');
    const link = join(project.root, 'linked-build');
    symlinkSync(target, link, 'junction');
    try {
      expect(ownsOutDir(join(link, 'site'), project.root)).toBe(false);
      expect(ownsOutDir(join(link, 'not-made-yet'), project.root)).toBe(false);
      await build(join(link, 'site'));
      expect(readdirSync(join(target, 'site'))).toContain('keep.txt');
    } finally {
      rmSync(link, { recursive: false, force: true });
    }
  });

  test('a project reached through a link owns its output folder, and a link to the project is refused as one', () => {
    const link = join(outside, 'project-link');
    symlinkSync(project.root, link, 'junction');
    try {
      expect(ownsOutDir(join(link, 'dist'), link, link)).toBe(true);
      expect(ownsOutDir(join(project.root, 'dist'), link, project.root)).toBe(true);
      const config = { outDir: link, entryPoints: [project.entryPath], inputHTMLFilePath: project.htmlPath };
      expect(outDirProblem(config, project.root, outside)).toContain('holds the project');
    } finally {
      rmSync(link, { recursive: false, force: true });
    }
  });

  test('a build writes through no link in a folder it did not empty, and leaves the user’s own links', async () => {
    const elsewhere = join(outside, 'elsewhere');
    mkdirSync(elsewhere, { recursive: true });
    const outDir = join(outside, 'kept');
    const link = async (name: string, run: () => Promise<void>): Promise<void> => {
      rmSync(outDir, { recursive: true, force: true });
      mkdirSync(outDir, { recursive: true });
      symlinkSync(elsewhere, join(outDir, name), 'junction');
      try {
        await run();
        expect(readdirSync(elsewhere)).toEqual([]);
      } finally {
        rmSync(join(outDir, name), { recursive: false, force: true });
      }
    };
    mkdirSync(join(project.root, 'public', 'docs'), { recursive: true });
    writeFileSync(join(project.root, 'public', 'docs', 'a.txt'), 'a');
    const kept = {
      emptyOutDir: false,
      assetsInputDir: join(project.root, 'public'),
      assetsOutputDir: join(outDir, 'assets'),
    };
    await link('uploads', () => build(outDir, kept));
    await link('assets', () => expect(build(outDir, kept)).rejects.toThrow(/assets is a link, and Thane writes there/));
    // A folder of the public folder: said as a file that was not copied, and the build goes on
    await link('docs', () => build(outDir, kept));
    // A link to nothing: a file written there would be made where the link leads
    symlinkSync(join(outside, 'never-made'), join(outDir, 'robots.txt.gz'), 'junction');
    await expect(build(outDir, kept)).rejects.toThrow(/robots\.txt\.gz is a link to a file outside the output folder/);
  });
});
