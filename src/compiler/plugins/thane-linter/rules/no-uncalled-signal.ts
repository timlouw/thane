/**
 * THANE414 — no-uncalled-signal
 *
 * A signal in a template is read by calling it. Without the call, the template gets the signal function itself:
 *
 *   html`<p>${count()}</p>`                   // ✅
 *   html`<p>${count}</p>`                     // ❌ shows the function's source code
 *   html`<p class=${theme}>…</p>`              // ❌ the same in an attribute
 *   html`<input @input=${query} />`            // ❌ calls the signal with the event, setting it to the event
 *   html`${when(show, html`…`)}`               // ❌ a function is always truthy
 *   html`${repeat(items, (i) => html`…`)}`      // ❌ a function is no list
 *
 * The same goes for what the file does with a signal anywhere else, where TypeScript takes a function without a
 * word:
 *
 *   if (!open) …                               // ❌ a function is always truthy, so `!open` is always false
 *   `/api/search?q=${query}`                  // ❌ the function's source code in the text
 *   JSON.stringify({ name })                   // ❌ a function is left out of what is sent
 *
 * One signal is given to `when()` itself: an async computed, `when(user, ready, { loading, failed })`, which
 * shows what the computed has to show, and not whether its value is truthy.
 *
 * A signal is a name the file declares as `signal(…)` or `computed(…)`, in the scope the template reads it
 * from, and whatever the build's type check knows for one: a store's, a member of an object (`cart.count`),
 * a signal prop (`props.count`).
 *
 * Two parts of the build report it, and each mistake once. TypeScript has an error of its own for every one of
 * these but the event's (a signal is a function, so it passes for a handler): the type check reports THANE414
 * in that error's place (tsc-type-checker/uncalled-signals.ts), and this rule leaves what the type check has
 * reported to it. So the rule reports the event's, those outside a template, and all of them where there is no
 * type error to replace: a file without types, where a signal is a name the file declares, and a file whose type
 * errors are turned off.
 */

import * as ts from 'typescript/ast';
import { ErrorCode, snippet } from '../../../errors.js';
import { FN } from '../../../utils/constants.js';
import { unwrapParens } from '../../../utils/ast-utils.js';
import { isSignalKind, type CalleeKind } from '../../../utils/callee-kinds.js';
import { declaredSignal, eventOfSlot, isTaggedWith, lintRule, slotsOf } from './lint-utils.js';

/** A name or a member that may be a signal: `count`, `cart.count`, `props.label` */
type Named = ts.Identifier | ts.PropertyAccessExpression;

/** A signal that a template, a condition or a text is given without its call */
export interface UncalledSignal {
  /** The signal as the template names it */
  node: Named;
  /** Where the expression it is starts, parentheses included: where the type check has its error for it */
  start: number;
  /**
   * In a template: an event's handler, the first argument of `when()` or `repeat()`, or any other `${…}`. Anywhere:
   * a condition, a part of a text, or in what `JSON.stringify()` is given.
   */
  position: 'event' | 'directive' | 'value' | 'condition' | 'text' | 'json';
  /** The `when()` or the `repeat()` it is the first argument of */
  call?: ts.CallExpression;
  message: string;
  fix: string;
}

/** Whether an expression is only asked whether it is truthy: in a condition, under `!`, or left of `&&` or `||` */
const isTested = (node: ts.Expression): boolean => {
  while (ts.isParenthesizedExpression(node.parent)) node = node.parent;
  const { parent } = node;
  if (ts.isPrefixUnaryExpression(parent)) return parent.operator === ts.SyntaxKind.ExclamationToken;
  if (ts.isIfStatement(parent) || ts.isWhileStatement(parent) || ts.isDoStatement(parent)) {
    return parent.expression === node;
  }
  if (ts.isConditionalExpression(parent) || ts.isForStatement(parent)) return parent.condition === node;
  if (!ts.isBinaryExpression(parent)) return false;
  const { kind } = parent.operatorToken;
  if (kind !== ts.SyntaxKind.AmpersandAmpersandToken && kind !== ts.SyntaxKind.BarBarToken) return false;
  return parent.left === node || isTested(parent);
};

const isPlus = (node: ts.Node): node is ts.BinaryExpression =>
  ts.isBinaryExpression(node) &&
  (node.operatorToken.kind === ts.SyntaxKind.PlusToken || node.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken);

/** Whether a `+` puts a text together: a string or a template literal is one of what it adds up */
const addsText = (node: ts.Expression): boolean => {
  const value = unwrapParens(node);
  return isPlus(value)
    ? addsText(value.left) || addsText(value.right)
    : ts.isStringLiteralLikeNode(value) || ts.isTemplateExpression(value);
};

/** Whether an expression is a part of a text: a `${…}` of a plain template literal, or added to a string */
const isInText = (node: ts.Expression): boolean => {
  while (ts.isParenthesizedExpression(node.parent)) node = node.parent;
  const { parent } = node;
  if (ts.isTemplateSpan(parent)) return !ts.isTaggedTemplateExpression(parent.parent.parent);
  if (!isPlus(parent)) return false;
  let sum: ts.BinaryExpression = parent;
  while (isPlus(sum.parent)) sum = sum.parent;
  return addsText(sum);
};

/** Whether an expression is what `JSON.stringify()` is given, or a value of an object or a list written there */
const isInJson = (node: ts.Expression): boolean => {
  let inner: ts.Node = node;
  while (
    ts.isParenthesizedExpression(inner.parent) ||
    ts.isObjectLiteralExpression(inner.parent) ||
    ts.isArrayLiteralExpression(inner.parent) ||
    ts.isShorthandPropertyAssignment(inner.parent) ||
    (ts.isPropertyAssignment(inner.parent) && inner.parent.initializer === inner)
  ) {
    inner = inner.parent;
  }
  const call = inner.parent;
  return (
    ts.isCallExpression(call) &&
    call.arguments[0] === inner &&
    ts.isPropertyAccessExpression(call.expression) &&
    call.expression.name.text === 'stringify' &&
    ts.isIdentifier(call.expression.expression) &&
    call.expression.expression.text === 'JSON'
  );
};

/**
 * Every place where a template of the file is given a signal itself, and every condition, text and
 * `JSON.stringify()` that is. `kindOf` says what a name is; `when()` takes an async computed itself.
 */
export const uncalledSignals = (
  sourceFile: ts.SourceFile,
  kindOf: (node: ts.Expression) => CalleeKind,
): UncalledSignal[] => {
  const isSignal = (node: Named): boolean => isDeclaredSignal(node) || isSignalKind(kindOf(node));
  const found: UncalledSignal[] = [];

  /** The expression when it is a bare name or member that is a signal */
  const signalItself = (node: ts.Expression | undefined): Named | undefined => {
    const bare = node && unwrapParens(node);
    return bare && (ts.isIdentifier(bare) || ts.isPropertyAccessExpression(bare)) && isSignal(bare) ? bare : undefined;
  };
  const written = (node: ts.Node): string => snippet(node.getText(sourceFile), 40);

  // when(show, …) and repeat(items, …), anywhere in a template's expressions
  const visitExpression = (node: ts.Node): void => {
    if (ts.isTaggedTemplateExpression(node)) return; // a nested template is visited on its own
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const directive = node.expression.text;
      const argument = directive === FN.WHEN || directive === FN.REPEAT ? node.arguments[0] : undefined;
      const signal = signalItself(argument);
      if (signal && argument && !(directive === FN.WHEN && kindOf(signal) === 'async-computed')) {
        const name = written(signal);
        found.push({
          node: signal,
          start: argument.getStart(sourceFile),
          position: 'directive',
          call: node,
          message:
            `\`${directive}(${name}, …)\` is given the signal \`${name}\` itself, a function, which ` +
            (directive === FN.WHEN ? 'is always truthy.' : 'lists nothing.'),
          fix: `Call it: \`${directive}(${name}(), …)\`.`,
        });
      }
    }
    node.forEachChild(visitExpression);
  };

  const visitName = (node: Named): void => {
    const position = isTested(node) ? 'condition' : isInText(node) ? 'text' : isInJson(node) ? 'json' : undefined;
    if (!position || !isSignal(node)) return;
    const name = written(node);
    const message = {
      condition: `\`${name}\` is asked whether it is truthy without its call: it is a signal, a function, which always is.`,
      text: `\`${name}\` is put into a text without its call: it is a signal, and the text gets the source code of a function.`,
      json: `\`${name}\` is given to \`JSON.stringify\` without its call: it is a signal, and JSON leaves a function out.`,
    }[position];
    found.push({
      node,
      start: node.getStart(sourceFile),
      position,
      message,
      fix: ts.isShorthandPropertyAssignment(node.parent)
        ? `Call it: \`${name}: ${name}()\`.`
        : `Call it: \`${name}()\`.`,
    });
  };

  const visit = (node: ts.Node): void => {
    if (ts.isTypeNode(node)) return;
    if (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)) visitName(node);
    if (isTaggedWith(node, [FN.HTML])) {
      for (const slot of slotsOf(node)) {
        // A two-way binding takes the signal itself: bind:value=${name}, and a bind: there is not is the
        // compiler's to report (THANE017). A `${…}` alone in a tag is the place of an element ref, and the
        // compiler and the type check say so of anything else there
        const taken = /\sbind:[\w-]*=["']?$/.test(slot.before) || slot.place === 'tag';
        const signal = taken ? undefined : signalItself(slot.expression);
        const event = eventOfSlot(slot);
        if (signal) {
          const name = written(signal);
          const start = slot.expression.getStart(sourceFile);
          found.push(
            event
              ? {
                  node: signal,
                  start,
                  position: 'event',
                  message: `\`@${event}=\${${name}}\` calls the signal \`${name}\` with the event, which sets it to the event.`,
                  // What a field's own events set is the field's value, which only the event holds
                  fix:
                    event === 'input' || event === 'change'
                      ? `Write a handler that sets it: \`@${event}=\${(e) => ${name}(e.currentTarget.value)}\`.`
                      : `Write the call the event runs, with the value to set: \`@${event}=\${${name}(…)}\`.`,
                }
              : {
                  node: signal,
                  start,
                  position: 'value',
                  message: `\`\${${name}}\` is the signal \`${name}\` itself, a function, and not its value.`,
                  fix: `Call it: \`\${${name}()}\`.`,
                },
          );
        }
        visitExpression(slot.expression);
      }
    }
    node.forEachChild(visit);
  };

  visit(sourceFile);
  return found;
};

/** Whether the file declares the name as a signal or a computed */
const isDeclaredSignal = (node: Named): boolean => ts.isIdentifier(node) && !!declaredSignal(node);

export const noUncalledSignal = lintRule(
  ErrorCode.NO_UNCALLED_SIGNAL,
  'error',
  ({ sourceFile, filePath, types, kindOf, text, report }) => {
    for (const site of uncalledSignals(sourceFile, kindOf)) {
      if (types.reportedUncalled(filePath, site.start)) continue;
      // A signal by its type alone may be one that is missing, and `when(found, …)` then asks whether it is there
      if (site.call && text(site.call.expression) === FN.WHEN && !isDeclaredSignal(site.node)) continue;
      if (
        site.position === 'condition' &&
        !isDeclaredSignal(site.node) &&
        types.mayBeMissing(filePath, site.node.getStart(sourceFile), site.node.end)
      ) {
        continue;
      }
      report(site.node, site.message, site.fix);
    }
  },
);
