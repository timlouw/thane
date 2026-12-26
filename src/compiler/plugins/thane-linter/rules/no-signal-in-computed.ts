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
 * `linked()` is given, there or by its name, and in a callback that function runs (`items().map((item) => signal(item))`).
 * A function that the computed calls is followed one call deep (`items().map(toRow)`, `items().map((item) => toRow(item))`),
 * into another file of the app too, unless it keeps what it makes and gives it again. A function the computed makes and
 * hands on (`{ add: () => signal(0) }`) makes when it is called, and is not reported; nor is the function of an async
 * computed, which runs once for a load.
 *
 * The call is thane's: a name the file imports from `thane`, or one it does not declare, and that no parameter or
 * variable inside the computed's function stands for.
 */

import * as ts from 'typescript/ast';
import { ErrorCode, snippet } from '../../../errors.js';
import { bare, isAsync } from '../../../utils/ast-utils.js';
import { FN } from '../../../utils/constants.js';
import { lintRule } from './lint-utils.js';
import {
  calledFunctions,
  derivationIn,
  findIn,
  keepsWhatItMakes,
  madeBy,
  readsThanes,
  runsNow,
} from './async-utils.js';

/** What a call of each makes, in a sentence */
const MADE: Record<string, string> = {
  [FN.SIGNAL]: 'a signal',
  [FN.COMPUTED]: 'a computed',
  [FN.LINKED]: 'a linked signal',
  [FN.EFFECT]: 'an effect',
};

/** A call of thane's that makes something */
const isMaker = (node: ts.Node): node is ts.CallExpression & { expression: ts.Identifier } =>
  ts.isCallExpression(node) &&
  ts.isIdentifier(node.expression) &&
  MADE[node.expression.text] !== undefined &&
  readsThanes(node.expression);

export const noSignalInComputed = lintRule(ErrorCode.NO_SIGNAL_IN_COMPUTED, 'error', ({ report, ...file }) => {
  const { sourceFile, text } = file;
  const { functionOf } = calledFunctions(file);

  /** What a function of the app makes each time it is called */
  const makerIn = (callee: ts.Expression): string | undefined => {
    const called = functionOf(callee);
    if (!called || isAsync(called) || keepsWhatItMakes(called)) return undefined;
    return findIn(called, isMaker)?.expression.text;
  };

  const visitDerivation = (body: ts.Node, call: ts.Node): void => {
    const where = madeBy(call, 20);
    const makes = (node: ts.Node, written: string, maker: string): void => {
      const lost =
        maker === FN.SIGNAL || maker === FN.LINKED
          ? 'each run makes it anew, and what was written to it is lost'
          : 'each run makes one more, and the ones before are not disposed';
      report(
        node,
        `\`${written}\` makes ${MADE[maker]!} inside ${where}: ${lost}.`,
        `Make it once, in the setup or the store, or in the function of an async computed, which runs once for each load.`,
      );
    };
    const visit = (node: ts.Node): void => {
      // A function that is not called here makes what it makes when it is called
      if (
        ts.isFunctionLike(node) &&
        !(ts.isCallExpression(node.parent) && node.parent.arguments.includes(node as never))
      ) {
        return;
      }
      if (isMaker(node)) {
        // What it is given is its own: a computed inside is visited on its own
        return makes(node, snippet(text(node), 24), node.expression.text);
      }
      if (ts.isCallExpression(node)) {
        const maker = makerIn(node.expression);
        if (maker) makes(node, `${snippet(text(node.expression), 20)}()`, maker);
        // `items().map(toRow)`
        for (const given of node.arguments) {
          const named = ts.isIdentifier(bare(given)) && runsNow(given) ? makerIn(bare(given)) : undefined;
          if (named) makes(given, `${snippet(text(given), 20)}()`, named);
        }
      }
      node.forEachChild(visit);
    };
    visit(body);
  };

  const visit = (node: ts.Node): void => {
    const derivation = derivationIn(node);
    if (derivation?.body && !isAsync(derivation)) visitDerivation(derivation.body, node);
    node.forEachChild(visit);
  };

  visit(sourceFile);
});
