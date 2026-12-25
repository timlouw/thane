/** What a `when()` condition is as its component mounts, read from its source at build time. */

import * as ts from 'typescript/ast';
import type { FirstValues } from './types.js';
import { parseExpression } from '../../typescript.js';

/** What a condition's value is when the compiler does not work it out: the branch is chosen as the component mounts */
const UNKNOWN = Symbol('unknown');

/** A value a condition can have at build time */
type Known = string | number | boolean | null | undefined;

/**
 * The value of an expression made of constants, signals' first values and operators on them, or UNKNOWN. It is
 * read from the syntax tree, one operator at a time, so nothing of the project runs in the build: a call that
 * is not a signal's read, a property, any other name and a template with a `${…}` are not worked out.
 */
const valueOf = (node: ts.Expression, signals: ReadonlyMap<string, Known>): Known | typeof UNKNOWN => {
  if (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isNonNullExpression(node)
  ) {
    return valueOf(node.expression, signals);
  }
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (node.kind === ts.SyntaxKind.NullKeyword) return null;
  if (ts.isIdentifier(node)) {
    if (node.text === 'undefined') return undefined;
    return node.text === 'NaN' ? NaN : node.text === 'Infinity' ? Infinity : UNKNOWN;
  }
  // A signal's read, `open()`: its first value
  if (ts.isCallExpression(node)) {
    const callee = node.expression;
    return node.arguments.length === 0 && ts.isIdentifier(callee) && signals.has(callee.text)
      ? signals.get(callee.text)
      : UNKNOWN;
  }
  if (ts.isTypeOfExpression(node)) {
    const operand = valueOf(node.expression, signals);
    return operand === UNKNOWN ? UNKNOWN : typeof operand;
  }
  if (ts.isPrefixUnaryExpression(node)) {
    const operand = valueOf(node.operand, signals);
    if (operand === UNKNOWN) return UNKNOWN;
    if (node.operator === ts.SyntaxKind.ExclamationToken) return !operand;
    // JavaScript's own operators, whatever the two values are: the casts are for the type check alone
    if (node.operator === ts.SyntaxKind.MinusToken) return -(operand as number);
    return node.operator === ts.SyntaxKind.PlusToken ? +(operand as number) : UNKNOWN;
  }
  if (ts.isConditionalExpression(node)) {
    const condition = valueOf(node.condition, signals);
    return condition === UNKNOWN ? UNKNOWN : valueOf(condition ? node.whenTrue : node.whenFalse, signals);
  }
  if (!ts.isBinaryExpression(node)) return UNKNOWN;

  const left = valueOf(node.left, signals);
  if (left === UNKNOWN) return UNKNOWN;
  const operator = node.operatorToken.kind;
  // The three that do not always read their right side
  if (operator === ts.SyntaxKind.AmpersandAmpersandToken) return left ? valueOf(node.right, signals) : left;
  if (operator === ts.SyntaxKind.BarBarToken) return left ? left : valueOf(node.right, signals);
  if (operator === ts.SyntaxKind.QuestionQuestionToken) return left ?? valueOf(node.right, signals);
  const right = valueOf(node.right, signals);
  if (right === UNKNOWN) return UNKNOWN;
  const a = left as number;
  const b = right as number;
  switch (operator) {
    case ts.SyntaxKind.EqualsEqualsEqualsToken:
      return left === right;
    case ts.SyntaxKind.ExclamationEqualsEqualsToken:
      return left !== right;
    case ts.SyntaxKind.EqualsEqualsToken:
      return left == right;
    case ts.SyntaxKind.ExclamationEqualsToken:
      return left != right;
    case ts.SyntaxKind.LessThanToken:
      return a < b;
    case ts.SyntaxKind.LessThanEqualsToken:
      return a <= b;
    case ts.SyntaxKind.GreaterThanToken:
      return a > b;
    case ts.SyntaxKind.GreaterThanEqualsToken:
      return a >= b;
    case ts.SyntaxKind.PlusToken:
      return a + b;
    case ts.SyntaxKind.MinusToken:
      return a - b;
    case ts.SyntaxKind.AsteriskToken:
      return a * b;
    case ts.SyntaxKind.SlashToken:
      return a / b;
    case ts.SyntaxKind.PercentToken:
      return a % b;
    default:
      return UNKNOWN;
  }
};

/**
 * What a `when()` condition is as the component first shows, when the compiler can tell: its branch is then
 * written into the template, and the page shows it without a step of its own.
 *
 * The condition is read as it is written (valueOf): constants, the first values of the signals it reads, and
 * the operators `!`, `&&`, `||`, `??`, the comparisons, arithmetic, `typeof` and `? :`. It is not run.
 *
 * @param jsExpression - The condition as written, e.g. "!loading()" or "a() && b()"
 * @param signalNames - The signals the condition reads
 * @param signalInitializers - Signal name → first value
 * @returns The condition's truth, or undefined when it is not known at build time
 */
export const safeEvaluateCondition = (
  jsExpression: string,
  signalNames: string[],
  signalInitializers: FirstValues,
): boolean | undefined => {
  const signals = new Map<string, Known>();
  for (const name of signalNames) {
    if (!signalInitializers.has(name)) return undefined;
    signals.set(name, signalInitializers.get(name));
  }
  const parsed = parseExpression(jsExpression);
  const statement = parsed.statements[0];
  if (parsed.statements.length !== 1 || !statement || !ts.isExpressionStatement(statement)) return undefined;
  const value = valueOf(statement.expression, signals);
  return value === UNKNOWN ? undefined : Boolean(value);
};
