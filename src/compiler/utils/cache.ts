import fs from 'node:fs';
import path from 'node:path';
import type * as ts from 'typescript/ast';
import { parse } from '../typescript.js';
import { safeReadFile } from './file-utils.js';

interface CachedFile {
  source: string;
  sourceFile: ts.SourceFile;
  /** File modification time at the point of caching (ms since epoch) */
  mtimeMs: number;
}

/** How many files are kept: past it, the one that was read the longest ago goes */
const MAX_FILES = 2000;

/**
 * Each project source as read and parsed once, while it is unchanged on disk. The build reads its files
 * here, and so does the type check (getSync), which runs first: the build then reads the type check's parses.
 * Files are keyed by their absolute path.
 */
class SourceFileCache {
  private cache = new Map<string, CachedFile>();

  /** The cached entry of `file` if it is still the file on disk, as the most recently used */
  private fresh(file: string, mtimeMs: number): CachedFile | undefined {
    const cached = this.cache.get(file);
    if (!cached || cached.mtimeMs !== mtimeMs) return undefined;
    this.cache.delete(file);
    this.cache.set(file, cached);
    return cached;
  }

  /** Parses a file that was read, and keeps it */
  private store(filePath: string, source: string, mtimeMs: number): CachedFile {
    const file = path.resolve(filePath);
    const entry = { source, sourceFile: parse(filePath, source), mtimeMs };
    this.cache.delete(file);
    if (this.cache.size >= MAX_FILES) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    this.cache.set(file, entry);
    return entry;
  }

  /** A file's text and parse */
  async get(filePath: string): Promise<{ source: string; sourceFile: ts.SourceFile } | null> {
    const file = path.resolve(filePath);
    let mtimeMs: number;
    try {
      mtimeMs = (await fs.promises.stat(file)).mtimeMs;
    } catch {
      return null;
    }
    const cached = this.fresh(file, mtimeMs);
    if (cached) return cached;

    const source = await safeReadFile(file);
    return source ? this.store(filePath, source, mtimeMs) : null;
  }

  /** The same for the type check, which cannot wait: null for a file that is not there */
  getSync(filePath: string): { source: string; sourceFile: ts.SourceFile } | null {
    const file = path.resolve(filePath);
    let mtimeMs: number;
    let source: string;
    try {
      mtimeMs = fs.statSync(file).mtimeMs;
      const cached = this.fresh(file, mtimeMs);
      if (cached) return cached;
      source = fs.readFileSync(file, 'utf8');
    } catch {
      return null;
    }
    return this.store(filePath, source, mtimeMs);
  }
}

export const sourceCache = new SourceFileCache();
