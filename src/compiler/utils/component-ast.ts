/** AST helpers for `defineComponent(…)` and `definePage(…)` calls. */

import * as ts from 'typescript/ast';
import { isDefinePageCall, writtenSelector } from './ast-utils.js';

/**
 * The setup function of a `defineComponent(…)` or `definePage(…)` call: the first argument of a component
 * (`defineComponent(() => …)`), and the second of a page, after its route's pattern
 * (`definePage('/users/:id', () => …)`). The second also where a component's call starts with a selector, which
 * a lint rule reports (THANE409): the rest of the file is still read. Undefined when that argument is missing or
 * is not an arrow function or function expression.
 */
export const getSetupFunction = (call: ts.CallExpression): ts.ArrowFunction | ts.FunctionExpression | undefined => {
  const arg = call.arguments[isDefinePageCall(call) || writtenSelector(call) ? 1 : 0];
  return arg && (ts.isArrowFunction(arg) || ts.isFunctionExpression(arg)) ? arg : undefined;
};

/** The expression inside any number of parentheses: `(({ … }))` gives the object literal. */
export const unwrapParens = (expr: ts.Expression): ts.Expression => {
  while (ts.isParenthesizedExpression(expr)) expr = expr.expression;
  return expr;
};

/** The value an expression writes, inside what changes nothing of it: parentheses, `as const` and `satisfies` */
export const writtenValue = (expr: ts.Expression): ts.Expression => {
  while (ts.isParenthesizedExpression(expr) || ts.isAsExpression(expr) || ts.isSatisfiesExpression(expr))
    expr = expr.expression;
  return expr;
};

/** The declaration that binds `name` among a statement's or a parameter's, inside a pattern too */
const boundBy = (node: ts.VariableDeclaration | ts.ParameterDeclaration, name: string): boolean => {
  const binds = (target: ts.BindingName): boolean =>
    ts.isIdentifier(target)
      ? target.text === name
      : target.elements.some((element) => !!element.name && binds(element.name));
  return binds(node.name);
};

/**
 * What the variable that a name reads is declared with, `html\`…\`` in `const header = html\`…\``: the nearest
 * declaration of the name around the place it is read at, as the language finds it. Undefined when that one is a
 * parameter, an import, a function, a part of a pattern, or has no value of its own.
 */
export const constantOf = (read: ts.Identifier): ts.Expression | undefined => {
  const name = read.text;
  /** The declaration of `name` in a scope: null where there is one that is no variable, undefined for none */
  const variable = (list: ts.VariableDeclarationList): ts.VariableDeclaration | undefined =>
    list.declarations.find((declaration) => boundBy(declaration, name));
  const among = (statements: readonly ts.Statement[]): ts.VariableDeclaration | null | undefined => {
    for (const statement of statements) {
      if (ts.isVariableStatement(statement)) {
        const found = variable(statement.declarationList);
        if (found) return found;
      } else if (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) {
        if (statement.name?.text === name) return null;
      } else if (ts.isImportDeclaration(statement) && statement.importClause) {
        const { name: main, namedBindings: named } = statement.importClause;
        const names = named ? (ts.isNamespaceImport(named) ? [named] : [...named.elements]) : [];
        if (main?.text === name || names.some((one) => one.name.text === name)) return null;
      }
    }
    return undefined;
  };
  for (let at: ts.Node = read.parent; at; at = at.parent) {
    let found: ts.VariableDeclaration | null | undefined;
    if (ts.isBlock(at) || ts.isSourceFile(at) || ts.isModuleBlock(at)) found = among(at.statements);
    else if (ts.isCaseBlock(at)) found = among(at.clauses.flatMap((clause) => [...clause.statements]));
    else if (ts.isFunctionLike(at)) {
      if (at.parameters.some((parameter) => ts.isParameterDeclaration(parameter) && boundBy(parameter, name)))
        return undefined;
    } else if (ts.isForStatement(at) || ts.isForOfStatement(at) || ts.isForInStatement(at)) {
      if (at.initializer && ts.isVariableDeclarationList(at.initializer)) found = variable(at.initializer);
    } else if (ts.isCatchClause(at) && at.variableDeclaration && boundBy(at.variableDeclaration, name)) {
      return undefined;
    }
    if (found === undefined) continue;
    return found && ts.isIdentifier(found.name) ? found.initializer : undefined;
  }
  return undefined;
};
