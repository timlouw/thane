/**
 * THANE436 — load-in-action
 *
 * A value kept by hand: an action loads it and writes it to a signal, and the app calls that action itself, as it
 * starts. The app then has to know what an async computed knows: that it loads, that it failed, and which of two
 * answers is the latest. A change shown over such a value has nowhere to go but into it, where the next answer
 * writes over it, or a save that failed has to take it out again.
 *
 *   const tasks = signal<Task[]>([]);
 *   const load = action(async () => {
 *     tasks(await fetchTasks());                          // ❌ a load
 *   });
 *   … onMount: () => { load(); }
 *
 *   const tasks = computed(async () => fetchTasks());     // ✅ `tasks.reload()` loads again
 *   const rename = action(async (id: number, title: string) => {
 *     tasks.optimistic((rows) => …, { key: `title ${id}` });
 *     await renameTask(id, title);
 *   });
 *
 * A load and a save look alike in an action: each may write what came back, `x(await call())`. Who calls it tells
 * them apart. A save is what the user did, and starts in the handler of an event. What the app calls itself has no
 * user behind it: from `onMount`, in a component's setup, or as a module loads. So an action is a load when both
 * are true:
 * - it writes to a signal something it waited for: `x(await call())`, a variable an `await` filled, or one worked
 *   out from such a variable; there, in `batch()`, or in a function of the file that it hands it to (writeIn);
 * - the app calls it itself, there and then: by its name, through a function or another action, in any file.
 *
 * It is reported once for each action, where it writes. Not reported:
 * - an action that only a handler calls, whatever it writes: a save that keeps its answer, a search on a button;
 * - one that an `effect()` calls. A load that follows a signal is written so, and so is a save of what is typed;
 * - one that writes no answer: `await ping(); online(true)`;
 * - one that also waits for something and leaves its answer: `await signIn(auth); user(auth.currentUser)` does
 *   something, and what it writes is what came of it. A load asks for a value and nothing else;
 * - a copy of what an async computed loaded, `rows(await tasks.load())`: that one is loaded already.
 */

import * as ts from 'typescript/ast';
import type { Diagnostic } from '../../../types.js';
import type { LintRuleDefinition } from './types.js';
import { ErrorCode, snippet } from '../../../errors.js';
import { UNTYPED, type CalleeKinds } from '../../../utils/callee-kinds.js';
import { FN } from '../../../utils/constants.js';
import { createReporter, declaredFunction, isDefineComponentExpr, isTaggedWith } from './lint-utils.js';
import {
  awaitIn,
  bare,
  declaredBy,
  functionGivenTo,
  givenTo,
  isThanes,
  namedInFile,
  names,
  runsNow,
  signalWrites,
  wrapped,
  writeIn,
  type FunctionWritten,
} from './async-utils.js';

/** The longest a diagnostic's sentence may be */
const MAX = 160;

/** The variables a declaration or an assignment fills: `rows`, `{ rows, total }`, `[first]` */
const variablesOf = (target: ts.Node): string[] => {
  if (ts.isIdentifier(target)) return [target.text];
  if (!ts.isObjectBindingPattern(target) && !ts.isArrayBindingPattern(target)) return [];
  return target.elements.flatMap((element) => (element.name ? variablesOf(element.name) : []));
};

/** A signal that an action writes with what it waited for */
interface Answer {
  /** The write, or the call of the function that makes it */
  at: ts.CallExpression;
  signal: ts.Expression;
  /** What was awaited */
  from: ts.Expression;
}

/** The answers that `fn` writes, as it runs and in what it runs there and then (`batch(() => …)`) */
const answersOf = (fn: FunctionWritten, isSignal: (callee: ts.Expression) => boolean): Answer[] => {
  const found: Answer[] = [];
  // Each variable that holds an answer, with what was awaited for it
  const filled = new Map<string, ts.Expression>();
  const answerIn = (value: ts.Node): ts.Expression | undefined => {
    const awaited = awaitIn(value);
    if (awaited) return awaited.expression;
    const variable = names(value, new Set(filled.keys()));
    return variable === undefined ? undefined : filled.get(variable);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionLike(node) && !runsNow(node)) return;
    const [target, value] =
      ts.isVariableDeclaration(node) && node.initializer
        ? [node.name, node.initializer]
        : ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
          ? [node.left, node.right]
          : [];
    const answer = value && answerIn(value);
    if (target && answer) for (const name of variablesOf(target)) filled.set(name, answer);
    if (ts.isCallExpression(node)) {
      const given = node.arguments.map(answerIn).find((from) => from !== undefined);
      if (given && isSignal(node.expression)) found.push({ at: node, signal: node.expression, from: given });
      else if (given && ts.isIdentifier(node.expression)) {
        const called = declaredFunction(node.expression);
        const written = called && writeIn(called, isSignal);
        if (written) found.push({ at: node, signal: written.expression, from: given });
      }
    }
    node.forEachChild(visit);
  };
  fn.body.forEachChild(visit);
  // `(rows) => rows(await …)`: a body that is one call
  if (!ts.isBlock(fn.body)) visit(fn.body);
  return found;
};

/** Whether `fn` waits for a call and leaves its answer, `await signIn(auth);`: it does something, which no load does */
const doesSomething = (fn: FunctionWritten): boolean => {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found || ts.isFunctionLike(node)) return;
    if (ts.isExpressionStatement(node)) {
      const statement = bare(node.expression);
      found = ts.isAwaitExpression(statement) && ts.isCallExpression(bare(statement.expression));
    }
    if (!found) node.forEachChild(visit);
  };
  if (ts.isBlock(fn.body)) visit(fn.body);
  return found;
};

/** Whether `value` is a component's `onMount`: `onMount: load`, `onMount: () => …`, `onMount() { … }`, `{ onMount }` */
const isMountHook = (value: ts.Node): boolean => {
  const member = ts.isMethodDeclaration(value) ? value : value.parent;
  return (
    (ts.isMethodDeclaration(member) || ts.isPropertyAssignment(member) || ts.isShorthandPropertyAssignment(member)) &&
    ts.isIdentifier(member.name) &&
    member.name.text === 'onMount'
  );
};

/** The name a function is called by: its own, or that of the `const` that holds it or the action it is given to */
const calledBy = (fn: ts.Node): ts.Identifier | undefined => {
  if (ts.isFunctionDeclaration(fn)) return fn.name;
  if (!ts.isArrowFunction(fn) && !ts.isFunctionExpression(fn)) return undefined;
  const { parent } = wrapped(givenTo(fn, FN.ACTION) ?? fn);
  return ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name) ? parent.name : undefined;
};

/** Where the app itself runs what `references` name, as a sentence says it; undefined where only a handler does */
const startOf = (
  references: readonly ts.Identifier[],
  types: CalleeKinds,
  seen: Set<ts.Identifier>,
): string | undefined => {
  for (const reference of references) {
    const start = startAt(reference, types, seen);
    if (start) return start;
  }
  return undefined;
};

const startAt = (reference: ts.Identifier, types: CalleeKinds, seen: Set<ts.Identifier>): string | undefined => {
  const named = wrapped(reference);
  if (isMountHook(named)) return 'from `onMount`';
  const call = named.parent;
  if (!ts.isCallExpression(call) || call.expression !== named) return undefined;
  let outer: ts.Node = call.parent;
  for (; !ts.isSourceFile(outer); outer = outer.parent) {
    // The handler of an event is written in the template as the call it makes: `@click=${load()}`
    if (isTaggedWith(outer, [FN.HTML])) return undefined;
    if (!ts.isFunctionLike(outer) || runsNow(outer)) continue;
    const value = ts.isMethodDeclaration(outer) ? outer : wrapped(outer as FunctionWritten);
    if (isMountHook(value)) return 'from `onMount`';
    if (isDefineComponentExpr(value.parent)) return 'in a setup';
    const name = calledBy(outer);
    if (!name || seen.has(name)) return undefined;
    seen.add(name);
    return startOf(types.referencesTo(name) ?? namedInFile(name, name.getSourceFile()), types, seen);
  }
  return 'as its module loads';
};

const check = (sourceFile: ts.SourceFile, filePath: string, types: CalleeKinds = UNTYPED): Diagnostic[] => {
  const { diagnostics, report } = createReporter(sourceFile, filePath, ErrorCode.LOAD_IN_ACTION, 'error');
  if (!isThanes(sourceFile, FN.ACTION)) return diagnostics;
  const isSignal = signalWrites(sourceFile, filePath, types);
  /** An expression as a sentence quotes it: on one line */
  const quoted = (node: ts.Node): string => node.getText(sourceFile).replace(/\s+/g, ' ').trim();

  /** Whether an async computed gave it: `tasks.load()` */
  const isLoaded = (from: ts.Expression): boolean => {
    const called = bare(from);
    if (!ts.isCallExpression(called) || !ts.isPropertyAccessExpression(called.expression)) return false;
    const { expression, name } = called.expression;
    return (
      name.text === 'load' &&
      types.kindAt(filePath, expression.getStart(sourceFile), expression.end) === 'async-computed'
    );
  };

  /** The fix: the async computed to declare, with the load in it where it is short and stands without the action */
  const fixOf = ({ signal, from }: Answer, fn: FunctionWritten): string => {
    const load = quoted(from);
    // What the action is given and what it works out: `fetchOrders(page)` is no load of a computed as it stands
    const own = new Set<string>();
    const visit = (node: ts.Node): void => {
      if (ts.isParameterDeclaration(node) || ts.isVariableDeclaration(node)) {
        for (const variable of variablesOf(node.name)) own.add(variable);
      }
      node.forEachChild(visit);
    };
    visit(fn);
    const name = ts.isIdentifier(signal) ? snippet(signal.text, 15) : undefined;
    const declared = (body: string): string =>
      name ? `Declare \`const ${name} = computed(${body})\`` : `Declare the signal as \`computed(${body})\``;
    const change = `\`${name ?? ''}.optimistic(…, { key })\` shows a change`;
    if (names(from, own)) {
      return `${declared('async () => …')}: it follows the signals it reads, and ${change}.`;
    }
    const sentence = (body: string): string =>
      `${declared(body)}: \`${name ?? ''}.reload()\` loads again, and ${change}.`;
    // A `fetch()` takes the computed's `signal` (THANE424), which the load as it is written does not have
    if (/\bfetch\s*\(/.test(load)) return sentence('async (signal) => …');
    const whole = sentence(`async () => ${load}`);
    return whole.length > MAX ? sentence('async () => …') : whole;
  };

  for (const { name, call } of declaredBy(sourceFile, (made) => !!functionGivenTo(made, FN.ACTION))) {
    const fn = functionGivenTo(call, FN.ACTION)!;
    const answer = answersOf(fn, isSignal).find(({ from }) => !isLoaded(from));
    if (!answer || doesSomething(fn)) continue;
    const references =
      types.referencesOf(filePath, name.getStart(sourceFile), name.end) ?? namedInFile(name, sourceFile);
    const start = startOf(references, types, new Set([name]));
    if (!start) continue;
    report(
      answer.at,
      `\`${snippet(name.text, 19)}()\` loads \`${snippet(quoted(answer.signal), 19)}\`, and is called ${start}: ` +
        'a load is an async computed, and an action saves what the user changes.',
      fixOf(answer, fn),
    );
  }
  return diagnostics;
};

export const loadInAction: LintRuleDefinition = {
  meta: {
    code: ErrorCode.LOAD_IN_ACTION,
    name: 'load-in-action',
    severity: 'error',
    description: 'A value the app loads itself is an async computed, and no signal that an action writes.',
  },
  check,
};
