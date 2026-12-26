/**
 * Module resolution as the project's TypeScript sees it, and the module graph of a build's entry points.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import * as ts from 'typescript/ast';
import { ModuleKind, ModuleResolutionKind, ScriptTarget, type RawCompilerOptions } from 'typescript/sync';
import { canonicalName, createModuleResolver as resolverFor, parseConfigFile } from '../typescript.js';
import { sourceCache } from './cache.js';
import { upwards } from './file-utils.js';

/** A module specifier to the project's own source file it names, or null for packages and anything unresolved */
export type ModuleResolver = (specifier: string, fromFile: string) => string | null;

const readCompilerOptions = (projectRoot: string): RawCompilerOptions => {
  const fallback: RawCompilerOptions = {
    module: ModuleKind.ESNext,
    moduleResolution: ModuleResolutionKind.Bundler,
    target: ScriptTarget.ES2022,
  };
  // The tsconfig.json of the project, or of the nearest folder above it that has one
  const file = upwards(path.resolve(projectRoot))
    .map((folder) => path.join(folder, 'tsconfig.json'))
    .find((config) => existsSync(config));
  if (!file) return fallback;
  return { ...fallback, ...parseConfigFile(file).options };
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

/** Imports of a file: local name to module specifier and imported name (`default` for a default import) */
export const importsOf = (sourceFile: ts.SourceFile): Map<string, { specifier: string; name: string }> => {
  const imports = new Map<string, { specifier: string; name: string }>();
  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const clause = statement.importClause;
    if (!clause) continue;
    const specifier = statement.moduleSpecifier.text;
    if (clause.name) imports.set(clause.name.text, { specifier, name: 'default' });
    if (clause.namedBindings && ts.isNamedImports(clause.namedBindings)) {
      for (const element of clause.namedBindings.elements) {
        imports.set(element.name.text, { specifier, name: (element.propertyName ?? element.name).text });
      }
    }
  }
  return imports;
};

/** The module an `import('…')` loads, as it is written; undefined for any other node, and for one that is worked out */
export const lazyImportOf = (node: ts.Node): string | undefined => {
  if (!ts.isCallExpression(node) || node.expression.kind !== ts.SyntaxKind.ImportKeyword) return undefined;
  const [specifier] = node.arguments;
  return specifier && ts.isStringLiteralLikeNode(specifier) ? specifier.text : undefined;
};

/**
 * The specifiers a module imports: static imports and re-exports, without the ones `leftOut` picks, and
 * `import('…')` with a literal
 */
export const importedSpecifiers = (
  sourceFile: ts.SourceFile,
  leftOut: (node: ts.ImportDeclaration | ts.ExportDeclaration) => boolean = () => false,
): string[] => {
  const specifiers: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const specifier = node.moduleSpecifier;
      if (specifier && ts.isStringLiteral(specifier) && !leftOut(node)) specifiers.push(specifier.text);
      return;
    }
    const lazy = lazyImportOf(node);
    if (lazy !== undefined) specifiers.push(lazy);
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
