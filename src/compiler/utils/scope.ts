/**
 * What the names of a file refer to, by the scopes they are read in: all that is known of a name without the type
 * check, which an excerpt and a project without a tsconfig.json have too.
 */
import * as ts from 'typescript/ast';
import { bare, boundNames } from './ast-utils.js';

/** Where a name is declared */
export interface Declared {
  /** The name, as its declaration writes it */
  name: ts.Identifier;
  /** What declares it: a variable, a parameter, a function, a class, an enum, or an import's clause or name */
  by: ts.Node;
  /** What it is declared in: the file, a block, a function, a loop or a `catch` */
  scope: ts.Node;
}

const NONE: ReadonlyMap<string, Declared> = new Map();
const declared = new WeakMap<ts.Node, ReadonlyMap<string, Declared>>();

/** The nodes of `scope` that each declare a name, or the names of a pattern, in it: undefined for a node that is no scope */
const declarationsIn = (scope: ts.Node): ts.Node[] | undefined => {
  const among = (statements: readonly ts.Statement[]): ts.Node[] =>
    statements.flatMap((statement): readonly ts.Node[] => {
      if (ts.isVariableStatement(statement)) return statement.declarationList.declarations;
      if (!ts.isImportDeclaration(statement)) return [statement];
      const clause = statement.importClause;
      const named = clause?.namedBindings;
      return [...(clause ? [clause] : []), ...(named ? (ts.isNamespaceImport(named) ? [named] : named.elements) : [])];
    });
  if (ts.isBlock(scope) || ts.isSourceFile(scope) || ts.isModuleBlock(scope)) return among(scope.statements);
  if (ts.isCaseBlock(scope)) return scope.clauses.flatMap((clause) => among(clause.statements));
  if (ts.isForStatement(scope) || ts.isForOfStatement(scope) || ts.isForInStatement(scope)) {
    const { initializer } = scope;
    return initializer && ts.isVariableDeclarationList(initializer) ? [...initializer.declarations] : [];
  }
  if (ts.isCatchClause(scope)) return scope.variableDeclaration ? [scope.variableDeclaration] : [];
  // The name of a function expression is its own, and a parameter of that name hides it
  if (ts.isFunctionLike(scope)) return [...(ts.isFunctionExpression(scope) ? [scope] : []), ...scope.parameters];
  return undefined;
};

/** The names that `scope` declares itself, each with its declaration: of two of one name, the later */
export const declaredIn = (scope: ts.Node): ReadonlyMap<string, Declared> => {
  const known = declared.get(scope);
  if (known) return known;
  const declarations = declarationsIn(scope);
  if (!declarations) return NONE;
  const names = new Map<string, Declared>();
  for (const by of declarations) {
    const name =
      ts.isVariableDeclaration(by) || ts.isParameterDeclaration(by)
        ? by.name
        : ts.isFunctionDeclaration(by) ||
            ts.isFunctionExpression(by) ||
            ts.isClassDeclaration(by) ||
            ts.isEnumDeclaration(by) ||
            ts.isImportClause(by) ||
            ts.isNamespaceImport(by) ||
            ts.isImportSpecifier(by)
          ? by.name
          : undefined;
    for (const one of name ? boundNames(name) : []) names.set(one.text, { name: one, by, scope });
  }
  declared.set(scope, names);
  return names;
};

/** The declaration that a read of a name refers to: the nearest around it. Undefined for a name the file does not declare */
export const declarationOf = (read: ts.Identifier): Declared | undefined => {
  for (let scope: ts.Node | undefined = read.parent; scope; scope = scope.parent) {
    const found = declaredIn(scope).get(read.text);
    if (found) return found;
  }
  return undefined;
};

/**
 * The keyword a declaration list is reported as: 'const' when the Const flag is set (`await using`
 * included), 'let', 'using', otherwise 'var'.
 */
export const declarationKeyword = ({ flags }: ts.VariableDeclarationList): 'const' | 'let' | 'var' | 'using' =>
  flags & ts.NodeFlags.Const
    ? 'const'
    : flags & ts.NodeFlags.Let
      ? 'let'
      : flags & ts.NodeFlags.Using
        ? 'using'
        : 'var';

/** How a statement declares a name; undefined for a parameter, a loop's or a `catch`'s variable, an import and the like */
export const keywordOf = ({ by }: Declared): ReturnType<typeof declarationKeyword> | undefined =>
  ts.isVariableDeclaration(by) && ts.isVariableDeclarationList(by.parent) && ts.isVariableStatement(by.parent.parent)
    ? declarationKeyword(by.parent)
    : undefined;

/** The module that a name is imported from; undefined for one that the file declares itself */
export const importedFrom = ({ by }: Declared): string | undefined => {
  const clause = ts.isImportSpecifier(by) ? by.parent.parent : ts.isNamespaceImport(by) ? by.parent : by;
  if (!ts.isImportClause(clause) || !ts.isImportDeclaration(clause.parent)) return undefined;
  return (clause.parent.moduleSpecifier as ts.StringLiteral).text;
};

/** What the variable that a name reads is declared with: `html\`…\`` for \`header\` where the file has \`const header = html\`…\`\` */
export const valueOf = (read: ts.Identifier): ts.Expression | undefined => {
  const by = declarationOf(read)?.by;
  return by && ts.isVariableDeclaration(by) && ts.isIdentifier(by.name) ? by.initializer : undefined;
};

/** The same, inside what changes nothing of it, of a variable that keeps its value: one declared with `const` */
export const constValue = (read: ts.Identifier): ts.Expression | undefined => {
  const found = declarationOf(read);
  const value = found && keywordOf(found) === 'const' ? valueOf(read) : undefined;
  return value && bare(value);
};
