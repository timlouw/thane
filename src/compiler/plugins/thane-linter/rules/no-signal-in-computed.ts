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

import ts from 'typescript';
import type { Diagnostic } from '../../../types.js';
import type { LintRuleDefinition } from './types.js';
import { ErrorCode, snippet } from '../../../errors.js';
import { isAsyncComputedCall } from '../../../utils/ast-utils.js';
import { FN } from '../../../utils/constants.js';
import { createReporter } from './lint-utils.js';
import { bare, isThanes } from './async-utils.js';

/** What is given a function that works out a value: a computed, and a linked signal */
const DERIVING = new Set(['computed', FN.LINKED]);

/** What a call of each makes, in a sentence */
const MADE: Record<string, string> = {
  signal: 'a signal',
  computed: 'a computed',
  [FN.LINKED]: 'a linked signal',
  effect: 'an effect',
};

/** The function `computed(…)` or `linked(…)` is given, when `node` is such a call and works out a value at once */
const derivationOf = (node: ts.Node): ts.ArrowFunction | ts.FunctionExpression | undefined => {
  if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression) || !DERIVING.has(node.expression.text)) {
    return undefined;
  }
  if (isAsyncComputedCall(node)) return undefined;
  const given = node.arguments[0] && bare(node.arguments[0]);
  return given && (ts.isArrowFunction(given) || ts.isFunctionExpression(given)) ? given : undefined;
};

/** The names a function declares inside it: its parameters, its variables and its functions, at any depth */
const namesInside = (fn: ts.Node): Set<string> => {
  const names = new Set<string>();
  const add = (binding: ts.BindingName): void => {
    if (ts.isIdentifier(binding)) {
      names.add(binding.text);
      return;
    }
    for (const element of binding.elements) if (!ts.isOmittedExpression(element)) add(element.name);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isParameter(node) || ts.isVariableDeclaration(node) || ts.isBindingElement(node)) add(node.name);
    else if ((ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node)) && node.name) names.add(node.name.text);
    ts.forEachChild(node, visit);
  };
  visit(fn);
  return names;
};

const check = (sourceFile: ts.SourceFile, filePath: string): Diagnostic[] => {
  const { diagnostics, report } = createReporter(sourceFile, filePath, ErrorCode.NO_SIGNAL_IN_COMPUTED, 'error');
  const text = (node: ts.Node): string => node.getText(sourceFile);
  const thanes = new Map<string, boolean>();
  const isThane = (name: string): boolean => {
    let known = thanes.get(name);
    if (known === undefined) thanes.set(name, (known = isThanes(sourceFile, name)));
    return known;
  };

  /** What a computed or a linked signal is called in a sentence: by the name it is declared under, where it has one */
  const named = (derivation: ts.Node): string => {
    let call: ts.Node = derivation.parent;
    while (!ts.isCallExpression(call)) call = call.parent;
    const kind =
      ((call as ts.CallExpression).expression as ts.Identifier).text === FN.LINKED ? 'linked signal' : 'computed';
    const declaration = call.parent;
    return (ts.isVariableDeclaration(declaration) || ts.isPropertyAssignment(declaration)) &&
      ts.isIdentifier(declaration.name)
      ? `the ${kind} \`${snippet(declaration.name.text, 20)}\``
      : `a ${kind}`;
  };

  const visitDerivation = (derivation: ts.ArrowFunction | ts.FunctionExpression): void => {
    const shadowed = namesInside(derivation);
    const where = named(derivation);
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
        if (made && !shadowed.has(maker) && isThane(maker)) {
          const lost =
            maker === 'signal' || maker === FN.LINKED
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
      ts.forEachChild(node, visit);
    };
    visit(derivation.body);
  };

  const visit = (node: ts.Node): void => {
    const derivation = derivationOf(node);
    if (derivation) visitDerivation(derivation);
    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
  return diagnostics;
};

export const noSignalInComputed: LintRuleDefinition = {
  meta: {
    code: ErrorCode.NO_SIGNAL_IN_COMPUTED,
    name: 'no-signal-in-computed',
    severity: 'error',
    description:
      'A computed can run again without a change in what it reads: a signal, computed or effect made in it is made again.',
  },
  check,
};
