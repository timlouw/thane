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
 * reported to it. So the rule reports the event's, and all of them where there is no type error to replace: a
 * file without types, where a signal is a name the file declares, and a file whose type errors are turned off.
 */

import ts from 'typescript';
import type { Diagnostic } from '../../../types.js';
import type { LintRuleDefinition } from './types.js';
import { ErrorCode, snippet } from '../../../errors.js';
import { FN } from '../../../utils/constants.js';
import { UNTYPED, isSignalKind, type CalleeKinds } from '../../../utils/callee-kinds.js';
import { aloneInTag } from '../../../utils/template-markup.js';
import {
  createReporter,
  declaredSignal,
  eventOfSlot,
  isTaggedWith,
  readsDeclaredSignal,
  slotsOf,
} from './lint-utils.js';

/** A name or a member that may be a signal: `count`, `cart.count`, `props.label` */
type Named = ts.Identifier | ts.PropertyAccessExpression;

/** A signal that a template is given without its call */
export interface UncalledSignal {
  /** The signal as the template names it */
  node: Named;
  /** Where the expression it is starts, parentheses included: where the type check has its error for it */
  start: number;
  /** An event's handler, the first argument of `when()` or `repeat()`, or any other `${…}` */
  position: 'event' | 'directive' | 'value';
  /** The `when()` or the `repeat()` it is the first argument of */
  call?: ts.CallExpression;
  message: string;
  fix: string;
}

const unwrap = (node: ts.Expression): ts.Expression => {
  while (ts.isParenthesizedExpression(node)) node = node.expression;
  return node;
};

/**
 * Every place where a template of the file is given a signal itself. `isSignal` says whether a name is one, and
 * `isAsync` whether it is an async computed, which `when()` takes itself.
 */
export const uncalledSignals = (
  sourceFile: ts.SourceFile,
  isSignal: (node: Named) => boolean,
  isAsync: (node: Named) => boolean,
): UncalledSignal[] => {
  const found: UncalledSignal[] = [];

  /** The expression when it is a bare name or member that is a signal */
  const signalItself = (node: ts.Expression | undefined): Named | undefined => {
    const bare = node && unwrap(node);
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
      if (signal && argument && !(directive === FN.WHEN && isAsync(signal))) {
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
    ts.forEachChild(node, visitExpression);
  };

  const visit = (node: ts.Node): void => {
    if (isTaggedWith(node, [FN.HTML])) {
      for (const slot of slotsOf(node)) {
        // A two-way binding takes the signal itself: bind:value=${name}, and a bind: there is not is the
        // compiler's to report (THANE017). A `${…}` alone in a tag is the place of an element ref, and the
        // compiler and the type check say so of anything else there
        const taken = /\sbind:[\w-]*=["']?$/.test(slot.before) || aloneInTag(slot.markup);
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
    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
  return found;
};

/** Whether the type check knows a name of the file for a signal or a computed */
export const isSignalByType =
  (sourceFile: ts.SourceFile, filePath: string, types: CalleeKinds) =>
  (node: Named): boolean => {
    return isSignalKind(types.kindAt(filePath, node.getStart(sourceFile), node.end));
  };

/** Whether the file declares the name as a signal or a computed */
export const isDeclaredSignal = (node: Named): boolean => ts.isIdentifier(node) && readsDeclaredSignal(node);

/**
 * Whether a name is an async computed: what the type check knows for one, and where it has no answer, a name
 * the file declares as `computed(async …)`
 */
export const isAsyncComputed =
  (sourceFile: ts.SourceFile, filePath: string, types: CalleeKinds) =>
  (node: Named): boolean => {
    const kind = types.kindAt(filePath, node.getStart(sourceFile), node.end);
    if (kind !== 'unknown') return kind === 'async-computed';
    return ts.isIdentifier(node) && declaredSignal(node) === 'async-computed';
  };

const check = (sourceFile: ts.SourceFile, filePath: string, types: CalleeKinds = UNTYPED): Diagnostic[] => {
  const { diagnostics, report } = createReporter(sourceFile, filePath, ErrorCode.NO_UNCALLED_SIGNAL, 'error');
  const byType = isSignalByType(sourceFile, filePath, types);
  const sites = uncalledSignals(
    sourceFile,
    (node) => isDeclaredSignal(node) || byType(node),
    isAsyncComputed(sourceFile, filePath, types),
  );
  for (const site of sites) {
    if (types.reportedUncalled(filePath, site.start)) continue;
    // A signal by its type alone may be one that is missing, and `when(found, …)` then asks whether it is there
    if (site.call?.expression.getText(sourceFile) === FN.WHEN && !isDeclaredSignal(site.node)) continue;
    report(site.node, site.message, site.fix);
  }
  return diagnostics;
};

export const noUncalledSignal: LintRuleDefinition = {
  meta: {
    code: ErrorCode.NO_UNCALLED_SIGNAL,
    name: 'no-uncalled-signal',
    severity: 'error',
    description: 'A signal in a template is called: ${count()}, not ${count}.',
  },
  check,
};
