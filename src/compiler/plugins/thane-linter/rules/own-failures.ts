/** Which functions catch what they fail with themselves, for the rules that ask that a failure is shown (THANE420, THANE421) */

import * as ts from 'typescript/ast';
import { bare, isWrittenFunction } from '../../../utils/ast-utils.js';
import { constValue, declarationOf } from '../../../utils/scope.js';
import { names, ownNodes, waits } from './async-utils.js';

/** Whether a block has a `throw` of its own: not in a function written inside it */
export const throwsIn = (block: ts.Block | undefined): boolean => {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found || ts.isFunctionLike(node) || ts.isClassLikeDeclaration(node)) return;
    if (ts.isThrowStatement(node)) found = true;
    else node.forEachChild(visit);
  };
  if (block) block.forEachChild(visit);
  return found;
};

/** Whether a statement writes to the console, which a production build leaves out */
const logs = (statement: ts.Statement): boolean =>
  ts.isExpressionStatement(statement) &&
  ts.isCallExpression(statement.expression) &&
  ts.isPropertyAccessExpression(statement.expression.expression) &&
  ts.isIdentifier(statement.expression.expression.expression) &&
  statement.expression.expression.expression.text === 'console';

/** Whether all a block does is write to the console */
const onlyLogs = (block: ts.Block): boolean => block.statements.length > 0 && block.statements.every(logs);

/**
 * Whether a `catch` tells what it caught before it throws it on: it reads the error, and calls something that is not
 * the console, as `catch (error) { problem(`${error}`); throw error; }` does
 */
const tellsFirst = ({ variableDeclaration, block }: ts.CatchClause): boolean => {
  const caught = variableDeclaration?.name;
  if (!caught || !ts.isIdentifier(caught)) return false;
  const end = block.statements.findIndex(ts.isThrowStatement);
  const before = block.statements.slice(0, end < 0 ? 0 : end).filter((statement) => !logs(statement));
  const named = new Set([caught.text]);
  return (
    before.some((statement) => names(statement, named)) &&
    before.some((statement) => ts.isExpressionStatement(statement) && ts.isCallExpression(statement.expression))
  );
};

/**
 * Whether `node` is in the `try` block of a `try` inside `fn` whose `catch` and `finally` throw nothing, and whose
 * `catch` does more than log. With `told`, the `catch` may throw what it told first (tellsFirst).
 */
const guarded = (node: ts.Node, fn: ts.Node, told: boolean): boolean => {
  for (let inner = node, outer = node.parent; outer && outer !== fn; inner = outer, outer = outer.parent) {
    if (
      ts.isTryStatement(outer) &&
      outer.tryBlock === inner &&
      outer.catchClause &&
      (!throwsIn(outer.catchClause.block) || (told && tellsFirst(outer.catchClause))) &&
      !onlyLogs(outer.catchClause.block) &&
      !throwsIn(outer.finallyBlock)
    ) {
      return true;
    }
  }
  return false;
};

/**
 * Whether `value` is a call, by its name, of a function of the file that never rejects (`settling` has the name as
 * its declaration writes it): an action, as what it threw is in that action's own `error()`, which this rule asks
 * about where that action is declared, or a function that catches its failures.
 */
const callsSettling = (value: ts.Expression, settling: ReadonlySet<ts.Identifier>): boolean => {
  const called = bare(value);
  if (!ts.isCallExpression(called) || !ts.isIdentifier(called.expression)) return false;
  const declared = declarationOf(called.expression);
  return !!declared && settling.has(declared.name);
};

/**
 * Whether a value is written as no promise: text, a number, `true`, `false`, `null`, `undefined`, an object, an array,
 * a choice of two such values, or what was awaited
 */
const isPlain = (value: ts.Expression): boolean =>
  ts.isAwaitExpression(value) ||
  ts.isObjectLiteralExpression(value) ||
  ts.isArrayLiteralExpression(value) ||
  (ts.isConditionalExpression(value) && isPlain(bare(value.whenTrue)) && isPlain(bare(value.whenFalse))) ||
  ts.isStringLiteral(value) ||
  ts.isNoSubstitutionTemplateLiteral(value) ||
  ts.isTemplateExpression(value) ||
  ts.isNumericLiteral(value) ||
  [ts.SyntaxKind.TrueKeyword, ts.SyntaxKind.FalseKeyword, ts.SyntaxKind.NullKeyword].includes(value.kind) ||
  (ts.isIdentifier(value) && value.text === 'undefined');

/**
 * Whether a function catches every failure itself: with a body in braces, it waits at least once, and every `await`
 * of its own, and every `return` of a value, is in the `try` block of a `try` whose `catch` and `finally` throw
 * nothing. A value returned there is awaited, or no call: a promise returned from a `try` rejects after the function
 * has left it. A value that is written as no promise is returned anywhere (isPlain). A call of one of the file's
 * `settling` functions cannot reject, and may be awaited or returned anywhere. With `told`, a `catch` may throw on
 * what it has told first: for an action, whose call does not reject.
 */
export const catchesItsFailures = (
  given: ts.Node | undefined,
  settling: ReadonlySet<ts.Identifier>,
  told = false,
): boolean => {
  if (!given || !(isWrittenFunction(given) || ts.isFunctionDeclaration(given))) return false;
  if (!given.body || !ts.isBlock(given.body)) return false;
  let waited = false;
  let open = false;
  ownNodes(given, (node) => {
    if (waits(node)) {
      waited = true;
      const safe = ts.isAwaitExpression(node) && callsSettling(node.expression, settling);
      if (!safe && !guarded(node, given, told)) open = true;
    } else if (ts.isReturnStatement(node) && node.expression) {
      if (callsSettling(node.expression, settling)) return;
      const value = bare(node.expression);
      if (isPlain(value)) return;
      const promised = ts.isCallExpression(value) || ts.isNewExpression(value);
      if (promised || !guarded(node, given, told)) open = true;
    }
  });
  return waited && !open;
};

/**
 * The names, as they are declared, of a file's functions that never reject: its `actions`, and each
 * `async function name()` or `const name = async () => …` that catches its failures.
 */
export const settlingFunctions = (
  sourceFile: ts.SourceFile,
  actions: readonly ts.Identifier[],
): ReadonlySet<ts.Identifier> => {
  const settling = new Set(actions);
  const visit = (node: ts.Node): void => {
    const fn = ts.isFunctionDeclaration(node)
      ? node
      : ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)
        ? constValue(node.name)
        : undefined;
    const { name } = node as ts.FunctionDeclaration | ts.VariableDeclaration;
    if (fn && catchesItsFailures(fn, settling)) settling.add(name as ts.Identifier);
    node.forEachChild(visit);
  };
  visit(sourceFile);
  return settling;
};

/** Whether a value says nothing of a failure: none, `undefined`, `null`, `''` or `[]`, which a page shows as if there were none */
const saysNothing = (value: ts.Expression | undefined): boolean =>
  !value ||
  value.kind === ts.SyntaxKind.NullKeyword ||
  (ts.isIdentifier(value) && value.text === 'undefined') ||
  ((ts.isStringLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value)) && value.text === '') ||
  (ts.isArrayLiteralExpression(value) && value.elements.length === 0);

/**
 * Whether a function catches every failure itself (catchesItsFailures), and what it gives says that it failed: each
 * of its `catch`es returns a value that is more than nothing (saysNothing), or is followed by a `return` of one.
 */
export const givesItsFailures = (given: ts.Node | undefined): boolean => {
  if (!catchesItsFailures(given, new Set())) return false;
  const returns: ts.ReturnStatement[] = [];
  const catches: ts.CatchClause[] = [];
  ownNodes(given as ts.FunctionLikeDeclaration, (node) => {
    if (ts.isReturnStatement(node)) returns.push(node);
    else if (ts.isCatchClause(node)) catches.push(node);
  });
  const says = ({ expression }: ts.ReturnStatement): boolean => !saysNothing(expression && bare(expression));
  return catches.every((clause) => {
    const own = returns.filter((node) => node.pos >= clause.pos && node.end <= clause.end);
    const later = returns.filter((node) => node.pos >= clause.end);
    return own.length > 0 ? own.every(says) : later.length > 0 && later.every(says);
  });
};

/**
 * Whether a `catch` of a function returns a value that holds what it caught, as one does that throws the failure of a
 * first load only: `catch (error) { if (!last) throw error; return { ...last, problem: error }; }`
 */
export const givesLaterFailures = (given: ts.Node | undefined): boolean => {
  if (!given || !isWrittenFunction(given)) return false;
  let gives = false;
  ownNodes(given, (node) => {
    if (!ts.isReturnStatement(node) || !node.expression) return;
    for (let outer: ts.Node = node.parent; outer !== given; outer = outer.parent) {
      const caught = ts.isCatchClause(outer) && outer.variableDeclaration?.name;
      if (caught && ts.isIdentifier(caught) && names(node.expression, new Set([caught.text]))) gives = true;
    }
  });
  return gives;
};
