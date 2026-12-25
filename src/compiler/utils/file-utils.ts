import fs from 'node:fs';
import path from 'node:path';
import type { BuildContext, ComponentDefinition } from '../types.js';
import { sourceCache } from './cache.js';
import { extractComponentDefinitions } from './ast-utils.js';
import { logger } from './logger.js';
import type * as ts from 'typescript/ast';

/** The definitions found in a parsed file: the cache keeps a file's parse while it is unchanged, so a rescan reuses them */
const definitionsByFile = new WeakMap<ts.SourceFile, ComponentDefinition[]>();

export const safeReadFile = async (filePath: string): Promise<string | null> => {
  try {
    return await fs.promises.readFile(filePath, 'utf8');
  } catch (err) {
    logger.verbose(`safeReadFile: failed to read "${filePath}": ${err instanceof Error ? err.message : err}`);
    return null;
  }
};

/** Folders that hold no source of the project */
const EXCLUDED_DIRS = new Set(['node_modules', 'dist', 'coverage']);

/**
 * The files under `dir` whose name passes `filter`. A folder whose name starts with a dot is a tool's (`.git`,
 * `.thane`, an output such as `.build`) and is passed over, as TypeScript does: what one build left there is no
 * source of another. `dir` itself may be one.
 */
export const collectFilesRecursively = async (
  dir: string,
  filter: (fileName: string) => boolean,
): Promise<string[]> => {
  const files: string[] = [];

  const collect = async (currentDir: string): Promise<void> => {
    try {
      const entries = await fs.promises.readdir(currentDir, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = path.join(currentDir, entry.name);
        if (entry.isDirectory()) {
          if (!entry.name.startsWith('.') && !EXCLUDED_DIRS.has(entry.name)) {
            await collect(fullPath);
          }
        } else if (entry.isFile() && filter(entry.name)) {
          files.push(path.normalize(fullPath));
        }
      }
    } catch (err) {
      // Skip directories that can't be read, but log for diagnostics
      logger.verbose(`collectFilesRecursively: skipping "${currentDir}": ${err instanceof Error ? err.message : err}`);
    }
  };

  await collect(dir);
  return files;
};

/** Content types by file extension, for the files a web app serves. */
const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.map': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
  '.wasm': 'application/wasm',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.bmp': 'image/bmp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
};

/**
 * The content type of a served file, from its extension; `application/octet-stream` when it is unknown.
 * Takes a URL path or a file path.
 */
export const getContentType = (url: string): string => {
  const name = url.slice(Math.max(url.lastIndexOf('/'), url.lastIndexOf('\\')) + 1);
  const dot = name.lastIndexOf('.');
  return (dot === -1 ? undefined : CONTENT_TYPES[name.slice(dot).toLowerCase()]) ?? 'application/octet-stream';
};

/**
 * Create a shared BuildContext by scanning the working directory and the project root for component files.
 */
export const createBuildContext = async (projectRoot?: string): Promise<BuildContext> => {
  const workspaceRoot = process.cwd();
  const tsFilter = (name: string) => name.endsWith('.ts') && !name.endsWith('.d.ts');

  const components: ComponentDefinition[] = [];

  // The source cache checks each file's modification time, so a rescan parses only what changed
  const roots = new Set([workspaceRoot, path.resolve(projectRoot ?? workspaceRoot)]);
  const found = await Promise.all([...roots].map((root) => collectFilesRecursively(root, tsFilter)));
  for (const filePath of new Set(found.flat())) {
    const cached = await sourceCache.get(filePath);
    if (cached) {
      let definitions = definitionsByFile.get(cached.sourceFile);
      if (!definitions) {
        definitions = extractComponentDefinitions(cached.sourceFile, filePath);
        definitionsByFile.set(cached.sourceFile, definitions);
      }
      components.push(...definitions);
    }
  }

  return { projectRoot: projectRoot ?? workspaceRoot, components };
};

/**
 * Scan again, for a rebuild in watch mode: a component file added (or removed) since the last scan
 * is found. The context is updated in place, since every plugin of the build holds it.
 */
export const refreshBuildContext = async (context: BuildContext): Promise<void> => {
  context.components = (await createBuildContext(context.projectRoot)).components;
};

/** `folder` and every folder above it, the nearest first */
export const upwards = (folder: string): string[] => {
  const above = path.dirname(folder);
  return above === folder ? [folder] : [folder, ...upwards(above)];
};

/**
 * The directory that owns a project: the nearest ancestor of `entryFile` that
 * contains a tsconfig.json or package.json, falling back to the entry's own
 * directory. Type sync and type checking are scoped to it so that building one
 * project never touches another project's generated types.
 */
export const resolveProjectRoot = (entryFile: string): string => {
  const entryDir = path.dirname(path.resolve(entryFile));
  const owns = (dir: string): boolean =>
    ['tsconfig.json', 'package.json'].some((name) => fs.existsSync(path.join(dir, name)));
  return upwards(entryDir).find(owns) ?? entryDir;
};

/**
 * Where a path really is, with every link on the way followed: the real path of the nearest folder above it that
 * exists, and the rest of it as written.
 */
export const realPathOf = (target: string): string => {
  const resolved = path.resolve(target);
  try {
    return fs.realpathSync(resolved);
  } catch {
    const parent = path.dirname(resolved);
    return parent === resolved ? resolved : path.join(realPathOf(parent), path.basename(resolved));
  }
};

/**
 * Stops at a link on the way from `folder` to `file`, which Thane writes, and at one in its place: a link names a
 * file or a folder somewhere else, and nothing is written or removed through one.
 */
export const refuseLinks = (folder: string, file: string): void => {
  let at = folder;
  for (const name of path.relative(folder, file).split(path.sep)) {
    at = path.join(at, name);
    if (fs.lstatSync(at, { throwIfNoEntry: false })?.isSymbolicLink()) {
      throw new Error(
        `${at} is a link, and Thane writes there: remove the link, and Thane makes a file or a folder of its own.`,
      );
    }
  }
};

/** Whether `target` is `folder` itself or lies inside it, as the two paths are written (no link is followed) */
export const isInside = (folder: string, target: string): boolean => {
  const relative = path.relative(path.resolve(folder), path.resolve(target));
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
};

/**
 * A warning when the project root lies above the folder Thane runs in. That folder has no package.json
 * or tsconfig.json of its own, so it builds as part of the enclosing one (a scratch app inside a
 * repository), which is rarely what was meant. Null when the root is that folder or elsewhere.
 */
export const projectRootWarning = (projectRoot: string, cwd: string = process.cwd()): string | null => {
  const inside = path.relative(path.resolve(projectRoot), path.resolve(cwd));
  if (!inside || inside.startsWith('..') || path.isAbsolute(inside)) return null;
  return (
    `${cwd} has no package.json or tsconfig.json, so it builds as part of ${projectRoot}: the type check ` +
    'and the generated .thane types cover that whole folder. Add a package.json here to build this folder on its own.'
  );
};

/**
 * The file a request path points at inside `distDir`, or null when the path is malformed or
 * leaves the directory. A URL pathname is percent-encoded (`My%20Logo.png`); it is decoded
 * before it is resolved, so file names with spaces or non-ASCII characters are found, and the
 * containment check runs on the decoded path, so an encoded `..%2F` cannot slip past it.
 */
export const resolveRequestPath = (distDir: string, pathname: string): string | null => {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  // No file has a NUL in its name, and the file system throws for one
  if (decoded.includes('\0')) return null;
  const root = path.resolve(distDir);
  const requested = path.resolve(root, '.' + decoded);
  return isInside(root, requested) ? requested : null;
};
