/**
 * What an app can import: the names each package entry exports, read from the entry's source. The docs check
 * and the agents' guide test both ask it what there is to document.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

/** The entries an app imports from, and the file each one is */
export const ENTRIES: Record<string, string> = {
  'thane': 'src/runtime/index.ts',
  'thane/router': 'src/runtime/router-exports.ts',
};

export interface EntryExports {
  /** What exists at run time: functions and constants */
  values: Set<string>;
  types: Set<string>;
}

/** The names a package entry exports, by what they are. `entry` is the file's path from the repository root. */
export const entryExports = (entry: string): EntryExports => {
  const file = ts.createSourceFile(
    entry,
    readFileSync(join(process.cwd(), entry), 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  const found: EntryExports = { values: new Set(), types: new Set() };
  for (const statement of file.statements) {
    if (ts.isExportDeclaration(statement)) {
      if (!statement.exportClause || !ts.isNamedExports(statement.exportClause)) {
        throw new Error(`${entry}: an export without a list of names: teach entryExports to follow it`);
      }
      for (const element of statement.exportClause.elements) {
        (statement.isTypeOnly || element.isTypeOnly ? found.types : found.values).add(element.name.text);
      }
    } else if (
      ts.canHaveModifiers(statement) &&
      ts.getModifiers(statement)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
    ) {
      if (ts.isVariableStatement(statement)) {
        for (const declaration of statement.declarationList.declarations) {
          found.values.add(declaration.name.getText(file));
        }
      } else if ('name' in statement && statement.name && ts.isIdentifier(statement.name as ts.Node)) {
        const isType = ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement);
        (isType ? found.types : found.values).add((statement.name as ts.Identifier).text);
      }
    }
  }
  return found;
};

/** The names a package entry exports, types included. */
export const exportsOf = (entry: string): Set<string> => {
  const { values, types } = entryExports(entry);
  return new Set([...values, ...types]);
};
