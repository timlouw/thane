/**
 * THANE432 — no-signal-in-computed
 *
 * A computed's function can run again without a change in what it reads: a read while subscribers run computes
 * again when any signal was written since. What the function makes is then made again. A signal is made anew with
 * its first value, and what was written to the one before is lost; an effect or a computed made there is one more
 * each run, and the ones before are not disposed:
 *
 *   const rows = computed(() => items().map((item) => signal(item)));          // ❌ made again on each run
 *
 *   const rows = signal(start.map((item) => signal(item)));                     // ✅ made once, in the setup
 *   const loaded = computed(async (abort) => (await api.items(abort)).map((item) => signal(item)));
 *                                                                                // ✅ made once for each load
 *
 * Reported for a call of `signal()`, `computed()`, `linked()` or `effect()` in the function a sync `computed()` or a
 * `linked()` is given, and in a callback that function runs (`items().map((item) => signal(item))`). A function it
 * makes and hands on (`{ add: () => signal(0) }`) makes when it is called, and is not reported; nor is a function
 * the computed calls, nor the function of an async computed, which runs once for a load.
 *
 * The call is thane's: a name the file imports from `thane`, or one it does not declare, and that no parameter or
 * variable inside the computed's function stands for.
 */

import * as ts from 'typescript/ast';
import { ErrorCode, snippet } from '../../../errors.js';
import type { WrittenFunction } from '../../../utils/ast-utils.js';
import { FN } from '../../../utils/constants.js';
import { lintRule } from './lint-utils.js';
import { derivationIn, isAsync, madeWith, readsThanes } from './async-utils.js';

/** What a call of each makes, in a sentence */
const MADE: Record<string, string> = {
  [FN.SIGNAL]: 'a signal',
  [FN.COMPUTED]: 'a computed',
  [FN.LINKED]: 'a linked signal',
  [FN.EFFECT]: 'an effect',
};

export const noSignalInComputed = lintRule(ErrorCode.NO_SIGNAL_IN_COMPUTED, 'error', ({ sourceFile, text, report }) => {
  const visitDerivation = (derivation: WrittenFunction): void => {
    const where = madeWith(derivation, 20);
    const visit = (node: ts.Node): void => {
      // A function that is not called here makes what it makes when it is called
      if (
        ts.isFunctionLike(node) &&
        !(ts.isCallExpression(node.parent) && node.parent.arguments.includes(node as never))
      ) {
        return;
      }
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
        const maker = node.expression.text;
        const made = MADE[maker];
        if (made && readsThanes(node.expression)) {
          const lost =
            maker === FN.SIGNAL || maker === FN.LINKED
              ? 'each run makes it anew, and what was written to it is lost'
              : 'each run makes one more, and the ones before are not disposed';
          report(
            node,
            `\`${snippet(text(node), 24)}\` makes ${made} inside ${where}: ${lost}.`,
            `Make it once, in the setup or the store, or in the function of an async computed, which runs once for each load.`,
          );
          // What it is given is its own: a computed inside is visited on its own
          return;
        }
      }
      node.forEachChild(visit);
    };
    visit(derivation.body);
  };

  const visit = (node: ts.Node): void => {
    const derivation = derivationIn(node);
    if (derivation && !isAsync(derivation)) visitDerivation(derivation);
    node.forEachChild(visit);
  };

  visit(sourceFile);
});
