/**
 * THANE421 — unhandled-action-failure
 *
 * A call of an action never rejects: what its function threw is in the action's `error()`, and nowhere else. An
 * action whose `error()` nothing reads fails with nothing on the page and nothing reported.
 *
 *   const save = action(async () => api.save(form()));
 *   html`<button @click=${save()}>Save</button>`                               // ❌ and when it fails?
 *
 *   html`
 *     <button @click=${save()} disabled=${save.pending()}>Save</button>
 *     ${when(save.error(), html`<p>${save.error()?.message}</p>`)}             // ✅
 *   `
 *
 * Reported where the action is declared, `const save = action(…)`, when nothing reads its `error`.
 *
 * The reads are those of every file, from the build's type check. An action that is handed on (a prop, an
 * argument, a member of an object) may have its `error()` read wherever it arrives, and is not reported. Without
 * a type check the rule knows the one file, and says nothing of an action the file exports.
 *
 * An action that catches its own failures throws nothing, and is not reported (catchesItsFailures):
 *
 *   const save = action(async () => {
 *     try { await api.save(form()); status('Saved'); } catch { status('Not saved'); }      // ✅
 *   });
 *
 * A call of another action of the file never rejects either, so waiting for one needs no `try`:
 *
 *   const save = action(async () => {
 *     try { await api.save(form()); } catch { return status('Not saved'); }
 *     await reload();                                                                      // ✅ reload is an action
 *   });
 */

import ts from 'typescript';
import type { Diagnostic } from '../../../types.js';
import type { LintRuleDefinition } from './types.js';
import { ErrorCode, snippet } from '../../../errors.js';
import { UNTYPED, type CalleeKinds } from '../../../utils/callee-kinds.js';
import { FN } from '../../../utils/constants.js';
import { createReporter } from './lint-utils.js';
import { bare, declaredBy, isThanes, ownNodes, usesOf, waits, type FunctionWritten } from './async-utils.js';

/** Whether a block has a `throw` of its own: not in a function written inside it */
const throwsIn = (block: ts.Block | undefined): boolean => {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found || ts.isFunctionLike(node) || ts.isClassLike(node)) return;
    if (ts.isThrowStatement(node)) found = true;
    else ts.forEachChild(node, visit);
  };
  if (block) ts.forEachChild(block, visit);
  return found;
};

/** Whether `node` is in the `try` block of a `try` inside `fn` whose `catch` and `finally` throw nothing */
const guarded = (node: ts.Node, fn: ts.Node): boolean => {
  for (let inner = node, outer = node.parent; outer && outer !== fn; inner = outer, outer = outer.parent) {
    if (
      ts.isTryStatement(outer) &&
      outer.tryBlock === inner &&
      outer.catchClause &&
      !throwsIn(outer.catchClause.block) &&
      !throwsIn(outer.finallyBlock)
    ) {
      return true;
    }
  }
  return false;
};

/** Whether a function declares `name` itself, as a parameter or a variable: the name is then not the file's */
const declares = (fn: FunctionWritten, name: string): boolean => {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (
      (ts.isParameter(node) || ts.isVariableDeclaration(node) || ts.isBindingElement(node)) &&
      ts.isIdentifier(node.name)
    ) {
      if (node.name.text === name) found = true;
    }
    ts.forEachChild(node, visit);
  };
  visit(fn);
  return found;
};

/**
 * Whether `value` is a call of one of the file's actions by its name. Such a call never rejects: what the action
 * threw is in that action's own `error()`, which this rule asks about where that action is declared.
 */
const callsAction = (value: ts.Expression, actions: ReadonlySet<string>, fn: FunctionWritten): boolean => {
  const called = bare(value);
  return (
    ts.isCallExpression(called) &&
    ts.isIdentifier(called.expression) &&
    actions.has(called.expression.text) &&
    !declares(fn, called.expression.text)
  );
};

/**
 * Whether the function an action is given catches every failure itself: written in the call with a body in
 * braces, it waits at least once, and every `await` of its own, and every `return` of a value, is in the `try`
 * block of a `try` whose `catch` and `finally` throw nothing. A value returned there is awaited, or no call: a
 * promise returned from a `try` rejects after the function has left it. A call of one of the file's `actions`
 * cannot reject, and may be awaited or returned anywhere.
 */
const catchesItsFailures = (call: ts.CallExpression, actions: ReadonlySet<string>): boolean => {
  const given = call.arguments[0] && bare(call.arguments[0]);
  if (!given || (!ts.isArrowFunction(given) && !ts.isFunctionExpression(given)) || !ts.isBlock(given.body)) {
    return false;
  }
  let waited = false;
  let open = false;
  ownNodes(given, (node) => {
    if (waits(node)) {
      waited = true;
      const safe = ts.isAwaitExpression(node) && callsAction(node.expression, actions, given);
      if (!safe && !guarded(node, given)) open = true;
    } else if (ts.isReturnStatement(node) && node.expression) {
      if (callsAction(node.expression, actions, given)) return;
      const value = bare(node.expression);
      const promised = ts.isCallExpression(value) || ts.isNewExpression(value);
      if (promised || !guarded(node, given)) open = true;
    }
  });
  return waited && !open;
};

const check = (sourceFile: ts.SourceFile, filePath: string, types: CalleeKinds = UNTYPED): Diagnostic[] => {
  const { diagnostics, report } = createReporter(sourceFile, filePath, ErrorCode.UNHANDLED_ACTION_FAILURE, 'error');
  if (!isThanes(sourceFile, FN.ACTION)) return diagnostics;

  const actions = declaredBy(
    sourceFile,
    (call) => ts.isIdentifier(call.expression) && call.expression.text === FN.ACTION && call.arguments.length > 0,
  );

  const names = new Set(actions.map(({ name }) => name.text));
  for (const { name, call } of actions) {
    if (catchesItsFailures(call, names)) continue;
    const uses = usesOf(name, sourceFile, filePath, types);
    if (!uses || uses.has('error') || uses.has('passed')) continue;
    const written = snippet(name.text, 32);
    report(
      name,
      `\`${written}\` is an action whose \`error()\` nothing reads, so a call of it that fails shows nothing.`,
      `Show it where the action is called: \`\${when(${written}.error(), html\`<p>Not saved</p>\`)}\`.`,
    );
  }
  return diagnostics;
};

export const unhandledActionFailure: LintRuleDefinition = {
  meta: {
    code: ErrorCode.UNHANDLED_ACTION_FAILURE,
    name: 'unhandled-action-failure',
    severity: 'error',
    description: 'What an action threw is in its error(), and nowhere else: something reads it.',
  },
  check,
};
