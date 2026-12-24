/**
 * THANE418 — no-write-in-computed
 *
 * A computed works out a value from the signals it reads. A signal written while it does so is a change that a
 * read causes: it happens whenever something reads the computed, as often and in whatever order that is.
 *
 *   const double = computed(() => {
 *     last(count());                               // ❌ a write inside the computed
 *     return count() * 2;
 *   });
 *
 *   const double = computed(() => count() * 2);   // ✅
 *   const last = computed(() => count());          // ✅ what was written is a value of its own
 *   effect(() => save(count()));                   // ✅ a side effect is an effect's
 *
 * Reported for a signal called with an argument in the function `computed()` is given, and in a callback that
 * function runs (`items().forEach((item) => seen(item.id))`). A function it makes and hands on
 * (`{ pick: () => picked(id) }`) writes when it is called, and is not reported.
 *
 * The function `linked()` is given works out a value in the same way, and is held to the same:
 * `linked(() => { last(count()); return count(); })` is reported.
 *
 * A function of the same file that the computed calls is followed one call deep (writeIn): `const bump = () =>
 * n(n() + 1)`, then `computed(() => bump())`, is reported at `bump()`.
 *
 * A signal is one the file declares with `signal(…)`, or one the build's type check knows for a signal (a
 * store's, a signal prop). A write that a function the rule does not follow makes (one of another module) is
 * reported as it runs, by a development build (signal.ts).
 */

import * as ts from 'typescript/ast';
import type { Diagnostic } from '../../../types.js';
import type { LintRuleDefinition } from './types.js';
import { ErrorCode, snippet } from '../../../errors.js';
import { UNTYPED, type CalleeKinds } from '../../../utils/callee-kinds.js';
import { createReporter, declaredFunction, declaredSignal } from './lint-utils.js';
import { writeIn } from './async-utils.js';
import { FN } from '../../../utils/constants.js';

/** What is given a function that works out a value: a computed, and a linked signal */
const DERIVING = new Set(['computed', FN.LINKED]);

/** Through what changes nothing of a value: parentheses, `!`, `as` and `satisfies` */
const bare = (node: ts.Expression): ts.Expression => {
  while (
    ts.isParenthesizedExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node)
  ) {
    node = node.expression;
  }
  return node;
};

/** The function `computed(…)` or `linked(…)` is given, when `node` is such a call */
const derivationOf = (node: ts.Node): ts.ArrowFunction | ts.FunctionExpression | undefined => {
  if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression) || !DERIVING.has(node.expression.text)) {
    return undefined;
  }
  const given = node.arguments[0];
  return given && (ts.isArrowFunction(given) || ts.isFunctionExpression(given)) ? given : undefined;
};

const check = (sourceFile: ts.SourceFile, filePath: string, types: CalleeKinds = UNTYPED): Diagnostic[] => {
  const { diagnostics, report } = createReporter(sourceFile, filePath, ErrorCode.NO_WRITE_IN_COMPUTED, 'error');
  const text = (node: ts.Node): string => node.getText(sourceFile);

  /** Whether a call with arguments of `callee` writes a signal */
  const writesSignal = (callee: ts.Expression): boolean => {
    const kind = types.kindAt(filePath, callee.getStart(sourceFile), callee.end);
    if (kind !== 'unknown') return kind === 'signal';
    const called = bare(callee);
    return ts.isIdentifier(called) && declaredSignal(called) === 'signal';
  };

  /** What a computed or a linked signal is called in a sentence: by the name it is declared under, where it has one */
  const named = (derivation: ts.Node): string => {
    const call = derivation.parent as ts.CallExpression;
    const kind = (call.expression as ts.Identifier).text === FN.LINKED ? 'linked signal' : 'computed';
    const declaration = call.parent;
    return (ts.isVariableDeclaration(declaration) || ts.isPropertyAssignment(declaration)) &&
      ts.isIdentifier(declaration.name)
      ? `the ${kind} \`${snippet(declaration.name.text, 32)}\``
      : `a ${kind}`;
  };

  const fix = (signal: ts.Expression): string =>
    `Make \`${snippet(text(signal), 24)}\` a \`computed\`, or a \`linked()\` signal when a handler writes it too, or write it where the change is made.`;

  const visitDerivation = (derivation: ts.ArrowFunction | ts.FunctionExpression): void => {
    const visit = (node: ts.Node): void => {
      // A computed inside is visited on its own
      if (derivationOf(node)) return;
      // A function that is not called here writes when it is called
      if (
        ts.isFunctionLike(node) &&
        !(ts.isCallExpression(node.parent) && node.parent.arguments.includes(node as never))
      ) {
        return;
      }
      if (ts.isCallExpression(node) && node.arguments.length > 0 && writesSignal(node.expression)) {
        report(
          node,
          `\`${snippet(text(node), 40)}\` writes a signal inside ${named(derivation)}, which only works out its value.`,
          fix(node.expression),
        );
      } else if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
        // A function of the file that the computed calls, one call deep
        const called = declaredFunction(node.expression);
        const written = called && called !== derivation ? writeIn(called, writesSignal) : undefined;
        if (written) {
          report(
            node,
            `\`${snippet(node.expression.text, 20)}()\` writes \`${snippet(text(written.expression), 24)}\` inside ` +
              `${named(derivation)}, which only works out its value.`,
            fix(written.expression),
          );
        }
      }
      node.forEachChild(visit);
    };
    visit(derivation.body);
  };

  const visit = (node: ts.Node): void => {
    const derivation = derivationOf(node);
    if (derivation) visitDerivation(derivation);
    node.forEachChild(visit);
  };

  visit(sourceFile);
  return diagnostics;
};

export const noWriteInComputed: LintRuleDefinition = {
  meta: {
    code: ErrorCode.NO_WRITE_IN_COMPUTED,
    name: 'no-write-in-computed',
    severity: 'error',
    description: 'A computed works out a value, and so does the function of a linked signal: neither writes a signal.',
  },
  check,
};
