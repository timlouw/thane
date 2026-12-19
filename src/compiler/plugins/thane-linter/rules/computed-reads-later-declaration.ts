/**
 * THANE431 — computed-reads-later-declaration
 *
 * A computed works out its value as it is made, and so does a linked signal. A `const` or a `let` that is declared
 * after it in the code that makes it does not exist yet, and reading it throws JavaScript's `ReferenceError: Cannot
 * access 'b' before initialization`, which says nothing of the computed:
 *
 *   const a = computed(() => b() + 1);              // ❌ `b` is declared after `a`
 *   const b = computed(() => count() * 2);
 *
 *   const b = computed(() => count() * 2);          // ✅ declared before the computed that reads it
 *   const a = computed(() => b() + 1);
 *
 * Two computeds that read each other are such a pair whatever their order: the first one made reads the other.
 *
 * Reported for a name read in the function `computed()` or `linked()` is given, and in a callback of an array's
 * method that the function calls (`items().map((item) => b() + item)`), that resolves to a `const` or `let` of a
 * scope around the call, declared after it, where the call runs as that scope runs (not in a function written
 * there, which may run once the name exists). A read in a branch is reported too: declared first, the name exists
 * whichever branch the first run takes.
 *
 * An async computed starts when it is first read, and is left alone.
 */

import ts from 'typescript';
import type { Diagnostic } from '../../../types.js';
import type { LintRuleDefinition } from './types.js';
import { ErrorCode, snippet } from '../../../errors.js';
import { isAsyncComputedCall, isNameOnly } from '../../../utils/ast-utils.js';
import { FN } from '../../../utils/constants.js';
import { createReporter, declarationKeyword } from './lint-utils.js';
import { bare } from './async-utils.js';

/** What makes a value as it is created: a computed, and a linked signal */
const DERIVING = new Set(['computed', FN.LINKED]);

/** The methods of an array whose callback runs while they are called */
const RUNS_CALLBACK = new Set([
  'map',
  'filter',
  'find',
  'findIndex',
  'findLast',
  'findLastIndex',
  'some',
  'every',
  'reduce',
  'reduceRight',
  'forEach',
  'flatMap',
  'sort',
  'toSorted',
]);

/** Whether a declaration's name, or one of the names it destructures, is `name`: that name's identifier */
const bound = (binding: ts.BindingName, name: string): ts.Identifier | undefined => {
  if (ts.isIdentifier(binding)) return binding.text === name ? binding : undefined;
  for (const element of binding.elements) {
    const found = ts.isOmittedExpression(element) ? undefined : bound(element.name, name);
    if (found) return found;
  }
  return undefined;
};

/** A declaration of a scope that the name `name` resolves to there */
type Resolved =
  { kind: 'variable'; name: ts.Identifier; list: ts.VariableDeclarationList; scope: ts.Node } | { kind: 'other' };

/** What the statements of one scope declare under `name` */
const declaredIn = (statements: readonly ts.Statement[], name: string, scope: ts.Node): Resolved | undefined => {
  for (const statement of statements) {
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        const found = bound(declaration.name, name);
        if (found) return { kind: 'variable', name: found, list: statement.declarationList, scope };
      }
    } else if (
      (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement) || ts.isEnumDeclaration(statement)) &&
      statement.name?.text === name
    ) {
      return { kind: 'other' };
    } else if (ts.isImportDeclaration(statement) && statement.importClause) {
      const clause = statement.importClause;
      const named = clause.namedBindings;
      if (
        clause.name?.text === name ||
        (named && ts.isNamespaceImport(named) && named.name.text === name) ||
        (named && ts.isNamedImports(named) && named.elements.some((element) => element.name.text === name))
      ) {
        return { kind: 'other' };
      }
    }
  }
  return undefined;
};

/** The declaration a read of a name resolves to, through the scopes around it; undefined for a global */
const resolve = (id: ts.Identifier): Resolved | undefined => {
  const name = id.text;
  for (let node: ts.Node = id.parent; ; node = node.parent) {
    if (ts.isFunctionLike(node)) {
      if (node.parameters.some((parameter) => bound(parameter.name, name))) return { kind: 'other' };
      // A function expression's own name
      if (ts.isFunctionExpression(node) && node.name?.text === name) return { kind: 'other' };
    }
    if (
      (ts.isForOfStatement(node) || ts.isForInStatement(node) || ts.isForStatement(node)) &&
      node.initializer &&
      ts.isVariableDeclarationList(node.initializer) &&
      node.initializer.declarations.some((declaration) => bound(declaration.name, name))
    ) {
      return { kind: 'other' };
    }
    if (ts.isCatchClause(node) && node.variableDeclaration && bound(node.variableDeclaration.name, name)) {
      return { kind: 'other' };
    }
    if (ts.isBlock(node) || ts.isSourceFile(node) || ts.isModuleBlock(node) || ts.isCaseClause(node)) {
      const found = declaredIn(node.statements, name, node);
      if (found) return found;
    }
    if (ts.isSourceFile(node)) return undefined;
  }
};

/** Whether `node` runs as `scope` runs: no function is written between them */
const runsWith = (node: ts.Node, scope: ts.Node): boolean => {
  for (let outer = node.parent; outer && outer !== scope; outer = outer.parent) {
    if (ts.isFunctionLike(outer) || ts.isClassLike(outer)) return false;
  }
  return true;
};

/** Whether a function is the callback of an array's method that runs it while it is called */
const isRunCallback = (fn: ts.Node): boolean => {
  let given = fn;
  while (ts.isParenthesizedExpression(given.parent)) given = given.parent;
  const call = given.parent;
  return (
    ts.isCallExpression(call) &&
    call.arguments.includes(given as ts.Expression) &&
    ts.isPropertyAccessExpression(call.expression) &&
    RUNS_CALLBACK.has(call.expression.name.text)
  );
};

const check = (sourceFile: ts.SourceFile, filePath: string): Diagnostic[] => {
  const { diagnostics, report } = createReporter(
    sourceFile,
    filePath,
    ErrorCode.COMPUTED_READS_LATER_DECLARATION,
    'error',
  );

  /** What a computed or a linked signal is called in a sentence, starting one: by its name, where it has one */
  const named = (call: ts.CallExpression): string => {
    const kind = (call.expression as ts.Identifier).text === FN.LINKED ? 'linked signal' : 'computed';
    let declaration: ts.Node = call;
    while (
      ts.isParenthesizedExpression(declaration.parent) ||
      ts.isAsExpression(declaration.parent) ||
      ts.isSatisfiesExpression(declaration.parent) ||
      ts.isNonNullExpression(declaration.parent)
    ) {
      declaration = declaration.parent;
    }
    const holder = declaration.parent;
    return (ts.isVariableDeclaration(holder) || ts.isPropertyAssignment(holder)) && ts.isIdentifier(holder.name)
      ? `The ${kind} \`${snippet(holder.name.text, 20)}\``
      : `A ${kind}`;
  };

  const visitDerivation = (call: ts.CallExpression, fn: ts.ArrowFunction | ts.FunctionExpression): void => {
    const reported = new Set<string>();
    const visit = (node: ts.Node): void => {
      if (ts.isTypeNode(node)) return;
      // A function written here runs when it is called, but for a callback an array's method runs now
      if (ts.isFunctionLike(node) && !isRunCallback(node)) return;
      if (ts.isIdentifier(node) && !isNameOnly(node) && !reported.has(node.text)) {
        const found = resolve(node);
        if (
          found?.kind === 'variable' &&
          (declarationKeyword(found.list) === 'const' || declarationKeyword(found.list) === 'let') &&
          found.name.getStart(sourceFile) >= call.end &&
          runsWith(call, found.scope)
        ) {
          reported.add(node.text);
          const later = snippet(node.text, 20);
          report(
            node,
            `${named(call)} reads \`${later}\` as it is made, and \`${later}\` is declared after it, so the read throws.`,
            `Declare \`${later}\` above it; if \`${later}\` reads it as well, work one of the two out from the signals both read.`,
          );
        }
        return;
      }
      ts.forEachChild(node, visit);
    };
    visit(fn.body);
  };

  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      DERIVING.has(node.expression.text) &&
      !isAsyncComputedCall(node)
    ) {
      const given = node.arguments[0] && bare(node.arguments[0]);
      if (given && (ts.isArrowFunction(given) || ts.isFunctionExpression(given))) visitDerivation(node, given);
    }
    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
  return diagnostics;
};

export const computedReadsLaterDeclaration: LintRuleDefinition = {
  meta: {
    code: ErrorCode.COMPUTED_READS_LATER_DECLARATION,
    name: 'computed-reads-later-declaration',
    severity: 'error',
    description: 'A computed works out its value as it is made: what it reads is declared before it.',
  },
  check,
};
