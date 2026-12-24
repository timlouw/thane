/**
 * Module resolution as the project's TypeScript sees it, and the module graph of a build's entry points.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import * as ts from 'typescript/ast';
import { ModuleKind, ModuleResolutionKind, ScriptTarget, type RawCompilerOptions } from 'typescript/sync';
import { canonicalName, createModuleResolver as resolverFor, parseConfigFile, readConfigFile } from '../typescript.js';
import { sourceCache } from './cache.js';

/** A module specifier to the project's own source file it names, or null for packages and anything unresolved */
export type ModuleResolver = (specifier: string, fromFile: string) => string | null;

/** The tsconfig.json of the project, or of the nearest folder above it that has one */
const findConfigFile = (folder: string): string | undefined => {
  const file = path.join(folder, 'tsconfig.json');
  if (existsSync(file)) return file;
  const above = path.dirname(folder);
  return above === folder ? undefined : findConfigFile(above);
};

const readCompilerOptions = (projectRoot: string): RawCompilerOptions => {
  const fallback: RawCompilerOptions = {
    module: ModuleKind.ESNext,
    moduleResolution: ModuleResolutionKind.Bundler,
    target: ScriptTarget.ES2022,
  };
  const file = findConfigFile(path.resolve(projectRoot));
  if (!file) return fallback;
  const { config, error } = readConfigFile(file);
  return error ? fallback : { ...fallback, ...parseConfigFile(file, config).options };
};

/**
 * TypeScript's module resolution with the project's tsconfig (paths, extensions, index files). `thane`
 * and other packages resolve to null: they hold no source of the project's.
 */
export const createModuleResolver = (projectRoot: string): ModuleResolver => {
  const resolver = resolverFor(readCompilerOptions(projectRoot));
  return (specifier, fromFile) => {
    if (specifier === 'thane' || specifier.startsWith('thane/')) return null;
    const resolved = resolver.resolveModuleName(specifier, path.dirname(fromFile)).resolvedModule;
    if (!resolved || resolved.isExternalLibraryImport || resolved.resolvedFileName.endsWith('.d.ts')) return null;
    return resolved.resolvedFileName;
  };
};

/** The specifiers a module imports: static imports and re-exports, and `import('…')` with a literal. */
const importedSpecifiers = (sourceFile: ts.SourceFile): string[] => {
  const specifiers: string[] = [];
  const visit = (node: ts.Node): void => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
      if (ts.isStringLiteral(node.moduleSpecifier)) specifiers.push(node.moduleSpecifier.text);
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] &&
      ts.isStringLiteralLikeNode(node.arguments[0])
    ) {
      specifiers.push(node.arguments[0].text);
    }
    node.forEachChild(visit);
  };
  visit(sourceFile);
  return specifiers;
};

/**
 * Every TypeScript source the entry points reach: through static imports, re-exports and `import()`
 * calls (lazily loaded routes), within the project. Absolute paths, entry points first.
 */
export const collectModuleGraph = async (entryPoints: string[], resolve: ModuleResolver): Promise<string[]> => {
  const seen = new Set<string>();
  const order: string[] = [];
  const queue = entryPoints.map((entry) => path.resolve(entry));
  while (queue.length > 0) {
    const file = queue.shift()!;
    const key = canonicalName(file);
    if (seen.has(key) || !/\.[cm]?tsx?$/.test(file) || file.endsWith('.d.ts')) continue;
    seen.add(key);
    const cached = await sourceCache.get(file);
    if (!cached) continue;
    order.push(file);
    for (const specifier of importedSpecifiers(cached.sourceFile)) {
      const target = resolve(specifier, file);
      if (target) queue.push(path.resolve(target));
    }
  }
  return order;
};
