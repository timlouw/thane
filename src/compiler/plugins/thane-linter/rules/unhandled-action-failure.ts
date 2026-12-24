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
 * A `catch` that only logs is no place a failure is shown: a production build has no `console`, and the user reads
 * none.
 *
 * And a call of an action that is waited for as if it could reject is reported where it is called, as its `catch`
 * never runs, and what stands after it runs when it failed too:
 *
 *   try { await save(); toast('Saved'); } catch { toast('Not saved'); }                    // ❌ always "Saved"
 *   if (await save()) toast('Saved'); else toast('Not saved');                             // ✅
 *
 * A call of another action of the file never rejects either, nor one of a function of the file that catches its own
 * failures, so waiting for one needs no `try`:
 *
 *   const save = action(async () => {
 *     try { await api.save(form()); } catch { return status('Not saved'); }
 *     await reload();                                                                      // ✅ reload is an action
 *   });
 */

import * as ts from 'typescript/ast';
import type { Diagnostic } from '../../../types.js';
import type { LintRuleDefinition } from './types.js';
import { ErrorCode, snippet } from '../../../errors.js';
import { UNTYPED, isReadonlyKind, type CalleeKinds } from '../../../utils/callee-kinds.js';
import { FN } from '../../../utils/constants.js';
import { constValue, createReporter } from './lint-utils.js';
import { bare, declaredBy, isThanes, ownNodes, usesOf, waits, type FunctionWritten } from './async-utils.js';

/** Whether a block has a `throw` of its own: not in a function written inside it */
const throwsIn = (block: ts.Block | undefined): boolean => {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found || ts.isFunctionLike(node) || ts.isClassLikeDeclaration(node)) return;
    if (ts.isThrowStatement(node)) found = true;
    else node.forEachChild(visit);
  };
  if (block) block.forEachChild(visit);
  return found;
};

/** Whether all a block does is write to the console, which a production build leaves out */
const onlyLogs = (block: ts.Block): boolean =>
  block.statements.length > 0 &&
  block.statements.every(
    (statement) =>
      ts.isExpressionStatement(statement) &&
      ts.isCallExpression(statement.expression) &&
      ts.isPropertyAccessExpression(statement.expression.expression) &&
      ts.isIdentifier(statement.expression.expression.expression) &&
      statement.expression.expression.expression.text === 'console',
  );

/**
 * Whether `node` is in the `try` block of a `try` inside `fn` whose `catch` and `finally` throw nothing, and whose
 * `catch` does more than log
 */
const guarded = (node: ts.Node, fn: ts.Node): boolean => {
  for (let inner = node, outer = node.parent; outer && outer !== fn; inner = outer, outer = outer.parent) {
    if (
      ts.isTryStatement(outer) &&
      outer.tryBlock === inner &&
      outer.catchClause &&
      !throwsIn(outer.catchClause.block) &&
      !onlyLogs(outer.catchClause.block) &&
      !throwsIn(outer.finallyBlock)
    ) {
      return true;
    }
  }
  return false;
};

type Written = FunctionWritten | ts.FunctionDeclaration;

/** Whether a function declares `name` itself, as a parameter or a variable: the name is then not the file's */
const declares = (fn: Written, name: string): boolean => {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (
      (ts.isParameterDeclaration(node) || ts.isVariableDeclaration(node) || ts.isBindingElement(node)) &&
      node.name &&
      ts.isIdentifier(node.name)
    ) {
      if (node.name.text === name) found = true;
    }
    node.forEachChild(visit);
  };
  visit(fn);
  return found;
};

/**
 * Whether `value` is a call, by its name, of a function of the file that never rejects: an action, as what it threw
 * is in that action's own `error()`, which this rule asks about where that action is declared, or a function that
 * catches its failures.
 */
const callsSettling = (value: ts.Expression, settling: ReadonlySet<string>, fn: Written): boolean => {
  const called = bare(value);
  return (
    ts.isCallExpression(called) &&
    ts.isIdentifier(called.expression) &&
    settling.has(called.expression.text) &&
    !declares(fn, called.expression.text)
  );
};

/** Whether a value is written as no promise: text, a number, `true`, `false`, `null`, `undefined`, or what was awaited */
const isPlain = (value: ts.Expression): boolean =>
  ts.isAwaitExpression(value) ||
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
 * has left it. A value that is written as no promise is returned anywhere (isPlain). A call of one of the file's `settling` functions cannot reject, and may be awaited or returned
 * anywhere.
 */
const catchesItsFailures = (given: ts.Node | undefined, settling: ReadonlySet<string>): boolean => {
  if (!given || !(ts.isArrowFunction(given) || ts.isFunctionExpression(given) || ts.isFunctionDeclaration(given))) {
    return false;
  }
  if (!given.body || !ts.isBlock(given.body)) return false;
  let waited = false;
  let open = false;
  ownNodes(given, (node) => {
    if (waits(node)) {
      waited = true;
      const safe = ts.isAwaitExpression(node) && callsSettling(node.expression, settling, given);
      if (!safe && !guarded(node, given)) open = true;
    } else if (ts.isReturnStatement(node) && node.expression) {
      if (callsSettling(node.expression, settling, given)) return;
      const value = bare(node.expression);
      if (isPlain(value)) return;
      const promised = ts.isCallExpression(value) || ts.isNewExpression(value);
      if (promised || !guarded(node, given)) open = true;
    }
  });
  return waited && !open;
};

/**
 * The names of a file's functions that never reject: its `actions`, and each `async function name()` or
 * `const name = async () => …` that catches its failures. A name that another function of the file has too, which
 * may reject, is left out.
 */
const settlingFunctions = (sourceFile: ts.SourceFile, actions: ReadonlySet<string>): ReadonlySet<string> => {
  const settling = new Set(actions);
  const open = new Set<string>();
  const visit = (node: ts.Node): void => {
    const [name, fn, constant] = ts.isFunctionDeclaration(node)
      ? [node.name, node, true]
      : ts.isVariableDeclaration(node) && node.initializer
        ? [node.name, bare(node.initializer), (node.parent.flags & ts.NodeFlags.Const) !== 0]
        : [];
    if (name && ts.isIdentifier(name) && fn && ts.isFunctionLike(fn)) {
      (constant && catchesItsFailures(fn, settling) ? settling : open).add(name.text);
    }
    node.forEachChild(visit);
  };
  visit(sourceFile);
  for (const name of open) settling.delete(name);
  return settling;
};

/** Whether a call may throw where it is written: any but `event.preventDefault()`, a read of a signal, and the like */
const mayThrow = (node: ts.Node): boolean =>
  ts.isNewExpression(node) || (ts.isCallExpression(node) && node.arguments.length > 0);

/** Whether what `.catch()` is given does nothing: `() => {}` */
const doesNothing = (given: ts.Expression | undefined): boolean =>
  !!given && ts.isArrowFunction(given) && ts.isBlock(given.body) && given.body.statements.length === 0;

/**
 * The calls of an action that a `catch` with something to do waits for in vain: the one `.catch()` is called on, and the first waited for
 * in a `try` whose every wait is for an action, and where nothing throws: no `throw`, and no other call with
 * arguments before it (`JSON.parse(text)`).
 */
const caughtCalls = (sourceFile: ts.SourceFile, isAction: (callee: ts.Expression) => boolean): ts.CallExpression[] => {
  const found: ts.CallExpression[] = [];
  const actionCall = (node: ts.Expression): ts.CallExpression | undefined => {
    const call = bare(node);
    return ts.isCallExpression(call) && isAction(call.expression) ? call : undefined;
  };
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === 'catch' &&
      !doesNothing(node.arguments[0])
    ) {
      const call = actionCall(node.expression.expression);
      if (call) found.push(call);
    } else if (ts.isTryStatement(node) && node.catchClause && node.catchClause.block.statements.length > 0) {
      const waited: ts.Node[] = [];
      const throwing: ts.Node[] = [];
      const within = (inner: ts.Node): void => {
        if (ts.isFunctionLike(inner)) return;
        if (waits(inner)) waited.push(inner);
        if (mayThrow(inner)) throwing.push(inner);
        inner.forEachChild(within);
      };
      within(node.tryBlock);
      const calls = waited.map((wait) => (ts.isAwaitExpression(wait) ? actionCall(wait.expression) : undefined));
      const [first] = calls;
      if (
        first &&
        calls.every(Boolean) &&
        !throwsIn(node.tryBlock) &&
        !throwing.some((other) => other !== first && other.pos < first.end)
      ) {
        found.push(first);
      }
    }
    node.forEachChild(visit);
  };
  visit(sourceFile);
  return found;
};

const check = (sourceFile: ts.SourceFile, filePath: string, types: CalleeKinds = UNTYPED): Diagnostic[] => {
  const { diagnostics, report } = createReporter(sourceFile, filePath, ErrorCode.UNHANDLED_ACTION_FAILURE, 'error');

  /** Whether a callee is an action: by its type, which has `pending` and `error` to read, or as the file declares it */
  const isAction = (callee: ts.Expression): boolean => {
    const [start, end] = [callee.getStart(sourceFile), callee.end];
    if (types.has(filePath)) {
      return ['pending', 'error'].every((member) => isReadonlyKind(types.kindAt(filePath, start, end, [member])));
    }
    const value = ts.isIdentifier(callee) ? constValue(callee) : undefined;
    return !!value && ts.isCallExpression(value) && value.expression.getText(sourceFile) === FN.ACTION;
  };
  for (const call of caughtCalls(sourceFile, isAction)) {
    const name = snippet(call.expression.getText(sourceFile), 20);
    report(
      call,
      `\`${snippet(call.getText(sourceFile), 32)}\` never rejects, so this \`catch\` never runs, and what is after the call runs when it failed too.`,
      `Ask what it gives, \`true\` when it worked, \`if (await ${name}(…)) … else …\`, and show \`${name}.error()\`, which holds what it threw.`,
    );
  }
  if (!isThanes(sourceFile, FN.ACTION)) return diagnostics;

  const actions = declaredBy(
    sourceFile,
    (call) => ts.isIdentifier(call.expression) && call.expression.text === FN.ACTION && call.arguments.length > 0,
  );

  const settling = settlingFunctions(sourceFile, new Set(actions.map(({ name }) => name.text)));
  for (const { name, call } of actions) {
    if (catchesItsFailures(call.arguments[0] && bare(call.arguments[0]), settling)) continue;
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
