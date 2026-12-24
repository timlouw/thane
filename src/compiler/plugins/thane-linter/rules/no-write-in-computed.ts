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
 * A function that the computed calls is followed one call deep: `const bump = () => n(n() + 1)`, then
 * `computed(() => bump())`, is reported at `bump()`. With the build's type check it is followed into another file of
 * the app too, by its name or as a member (`cart.touch()`).
 *
 * A signal is one the file declares with `signal(…)`, or one the build's type check knows for a signal (a
 * store's, a signal prop). A write that a function the rule does not follow makes (a package's, or one two calls
 * deep) is reported as it runs, by a development build (signal.ts).
 */

import * as ts from 'typescript/ast';
import { ErrorCode, snippet } from '../../../errors.js';
import type { WrittenFunction } from '../../../utils/ast-utils.js';
import { lintRule } from './lint-utils.js';
import { calledFunctions, derivationIn, madeWith } from './async-utils.js';

export const noWriteInComputed = lintRule(ErrorCode.NO_WRITE_IN_COMPUTED, 'error', ({ report, ...file }) => {
  const { sourceFile, text, kindOf } = file;
  const { writeOf } = calledFunctions(file);

  const fix = (signal: ts.Expression): string =>
    `Make \`${snippet(text(signal), 24)}\` a \`computed\`, or a \`linked()\` signal when a handler writes it too, or write it where the change is made.`;

  const visitDerivation = (derivation: WrittenFunction): void => {
    const where = madeWith(derivation, 32);
    const visit = (node: ts.Node): void => {
      // A computed inside is visited on its own
      if (derivationIn(node)) return;
      // A function that is not called here writes when it is called
      if (
        ts.isFunctionLike(node) &&
        !(ts.isCallExpression(node.parent) && node.parent.arguments.includes(node as never))
      ) {
        return;
      }
      if (ts.isCallExpression(node) && node.arguments.length > 0 && kindOf(node.expression) === 'signal') {
        report(
          node,
          `\`${snippet(text(node), 40)}\` writes a signal inside ${where}, which only works out its value.`,
          fix(node.expression),
        );
      } else if (ts.isCallExpression(node)) {
        // The function that the computed calls, one call deep
        const written = writeOf(node.expression);
        if (written) {
          report(
            node,
            `\`${snippet(text(node.expression), 20)}()\` writes \`${snippet(text(written.expression), 24)}\` inside ` +
              `${where}, which only works out its value.`,
            fix(written.expression),
          );
        }
      }
      node.forEachChild(visit);
    };
    visit(derivation.body);
  };

  const visit = (node: ts.Node): void => {
    const derivation = derivationIn(node);
    if (derivation) visitDerivation(derivation);
    node.forEachChild(visit);
  };

  visit(sourceFile);
});
