/**
 * THANE423 — async-write-outside-action
 *
 * A signal written when a promise settles, by hand, is written whenever that happens. Of two loads the one that
 * answers last wins, whichever was asked for last; a promise that rejects writes nothing, and what was showing
 * "loading" goes on showing it.
 *
 *   onMount: () => {
 *     api.user(id()).then((found) => user(found));          // ❌ in `.then()`
 *   }
 *   const load = async () => {
 *     loading(true);
 *     user(await api.user(id()));                           // ❌ after an `await`
 *     loading(false);                                       // ❌
 *   };
 *
 *   const user = computed(async (signal) => api.user(id(), signal));    // ✅ a value that is loaded
 *   const rename = action(async (name: string) => {                     // ✅ a change the user makes, saved
 *     await api.rename(name);
 *     saved(name);
 *   });
 *
 * The fix quotes the load where it can: when a write is given what the promise gave (`user(found)`,
 * `user(await api.user(id()))`, a variable an `await` filled), the promise is the load, and the fix of every
 * write of that function is the computed to declare, `const user = computed(async () => api.user(id()))`, with
 * `…` for a promise too long for the sentence. A function that writes what it waited for may still be a save
 * that writes its answer, so the fix says where each of the two goes: a save is an action, and an action is where
 * a write after an `await` is allowed. Told only that the write is an error, a writer of the code takes it that
 * no signal is written after an `await` anywhere, and writes its saves as async computeds.
 *
 * Reported for a signal called with an argument:
 * - in a function given to `.then()`, `.catch()` or `.finally()`, written there or by its name, `.then(apply)`, and
 *   for a signal given to one as its callback, `.then(user)`;
 * - in a function given to one of the file's own that runs it when a promise has settled: `settle(load(), apply)`,
 *   where `settle` gives its parameter to `.then()`, or calls it in one or after an `await`;
 * - in an `async` function, where an `await` (or a `for await`) comes before it.
 *
 * Not in the function of an action, nor in a function written inside one: an action may write after an `await`.
 * Not in a `computed`, which writes no signal at all (THANE418). And not what a function inside an `async`
 * function does: a connection's handler, `socket.onmessage = (message) => price(…)`, writes when the connection
 * says so.
 *
 * A signal is one the file declares with `signal(…)`, or one the build's type check knows for a signal. A
 * function of the same file that is called there is followed one call deep (writeIn), and reported at the call:
 * `finish()` after an `await`, where `const finish = () => loading(false)`. A write that a function of another
 * module makes is not seen.
 */

import ts from 'typescript';
import type { Diagnostic } from '../../../types.js';
import type { LintRuleDefinition } from './types.js';
import { ErrorCode, snippet } from '../../../errors.js';
import { UNTYPED, type CalleeKinds } from '../../../utils/callee-kinds.js';
import { FN } from '../../../utils/constants.js';
import { createReporter, declaredFunction, type DeclaredFunction } from './lint-utils.js';
import {
  bare,
  callAround,
  functionAround,
  isAsync,
  isThanes,
  ownNodes,
  reaches,
  signalWrites,
  waits,
  writeIn,
} from './async-utils.js';

/** The methods of a promise that are given what runs when it has settled */
const SETTLED = new Set(['then', 'catch', 'finally']);

const WHY = 'outside an `action()`: nothing knows which call started last, or that one failed.';
/** Where the other of the two goes: a function that writes what it waited for may be a save that writes its answer */
const SAVE = 'a save is `action(async () => …)`, which may write signals after its `await`.';
const FIX = `A load is \`computed(async (signal) => …)\` in its signal's place; ${SAVE}`;
/** The longest a diagnostic's sentence may be */
const MAX = 160;

/** What a function loads: the promise whose value it writes to a signal, and that signal where it is written by name */
interface Load {
  from: string;
  name?: string;
}

/** The fix that names the load: the async computed to declare in place of the signal the value is written to */
const fixOf = (load: Load | undefined): string => {
  // A `fetch()` takes the computed's `signal` (THANE424), which the load as it is written does not have
  if (!load || /\bfetch\s*\(/.test(load.from)) return FIX;
  const name = load.name && snippet(load.name, 20);
  const sentence = (from: string): string =>
    name
      ? `A load is \`const ${name} = computed(async () => ${from})\`; ${SAVE}`
      : `A load is \`computed(async () => ${from})\` in its signal's place; ${SAVE}`;
  const whole = sentence(load.from);
  return whole.length > MAX ? sentence('…') : whole;
};

/** Whether `node` names one of `names` anywhere in it */
const names = (node: ts.Node, named: ReadonlySet<string>): string | undefined => {
  let found: string | undefined;
  const visit = (inner: ts.Node): void => {
    if (found) return;
    if (ts.isIdentifier(inner) && named.has(inner.text)) found = inner.text;
    else ts.forEachChild(inner, visit);
  };
  visit(node);
  return found;
};

/** The first `await` in `node`, not one of a function written in it */
const awaitIn = (node: ts.Node): ts.AwaitExpression | undefined => {
  let found: ts.AwaitExpression | undefined;
  const visit = (inner: ts.Node): void => {
    if (found || ts.isFunctionLike(inner)) return;
    if (ts.isAwaitExpression(inner)) found = inner;
    else ts.forEachChild(inner, visit);
  };
  visit(node);
  return found;
};

/** The call of a promise's method that `node` is: `load().then(…)` */
const settledCall = (node: ts.Node): string | undefined =>
  ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && SETTLED.has(node.expression.name.text)
    ? node.expression.name.text
    : undefined;

/**
 * The places of the parameters of `fn` that run when a promise has settled: one it gives to `.then()`, and one it
 * calls in a function given to `.then()` or after an `await`.
 */
const settledParameters = (fn: DeclaredFunction): Set<number> => {
  const places = new Map<string, number>();
  fn.parameters.forEach(({ name }, index) => ts.isIdentifier(name) && places.set(name.text, index));
  const found = new Set<number>();
  if (places.size === 0 || !fn.body) return found;
  const waiting: ts.Node[] = [];
  if (isAsync(fn)) ownNodes(fn, (inner) => void (waits(inner) && waiting.push(inner)));
  const take = (node: ts.Expression): void => {
    const given = bare(node);
    const place = ts.isIdentifier(given) ? places.get(given.text) : undefined;
    if (place !== undefined) found.add(place);
  };
  const visit = (node: ts.Node): void => {
    if (settledCall(node)) (node as ts.CallExpression).arguments.forEach(take);
    else if (ts.isCallExpression(node)) {
      const around = functionAround(node);
      const later =
        around === fn
          ? waiting.some((wait) => reaches(wait, node, fn))
          : !!around && ts.isCallExpression(around.parent) && !!settledCall(around.parent);
      if (later) take(node.expression);
    }
    ts.forEachChild(node, visit);
  };
  visit(fn.body);
  return found;
};

const check = (sourceFile: ts.SourceFile, filePath: string, types: CalleeKinds = UNTYPED): Diagnostic[] => {
  const { diagnostics, report } = createReporter(sourceFile, filePath, ErrorCode.ASYNC_WRITE_OUTSIDE_ACTION, 'error');
  const isSignal = signalWrites(sourceFile, filePath, types);
  const text = (node: ts.Node): string => node.getText(sourceFile);
  /** A promise as the fix quotes it: on one line */
  const quoted = (promise: ts.Node): string => text(promise).replace(/\s+/g, ' ').trim();
  const actions = isThanes(sourceFile, FN.ACTION);
  // A write is reported once: one in the callback of a `.then()` may come after an `await` of that callback too
  const reported = new Set<ts.Node>();

  /** Whether `node` is where this rule looks: not in an action's function, and not in a computed's */
  const looksAt = (node: ts.Node): boolean =>
    !(actions && callAround(node, FN.ACTION)) && !callAround(node, 'computed');

  const isWrite = (node: ts.Node): node is ts.CallExpression =>
    ts.isCallExpression(node) && node.arguments.length > 0 && isSignal(node.expression);

  /** The longest an expression is quoted at in a sentence that says `where` */
  const room = (where: string, most: number, left = 59): number => Math.min(most, left - where.length);

  const write = (node: ts.CallExpression, where: string, load?: Load): void => {
    if (reported.has(node)) return;
    reported.add(node);
    report(node, `\`${snippet(text(node), room(where, 40))}\` writes a signal ${where} ${WHY}`, fixOf(load));
  };

  /** The load of a write or a call that is given `value`: its promise, and for a write the signal's name */
  const loadOf = (node: ts.CallExpression, from: ts.Expression, direct: boolean): Load => ({
    from: quoted(from),
    ...(direct && ts.isIdentifier(node.expression) ? { name: node.expression.text } : {}),
  });

  /** The write that a call of a function of the file makes, one call deep (writeIn) */
  const writeOfCall = (node: ts.Node): ts.CallExpression | undefined => {
    if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression)) return undefined;
    const called = declaredFunction(node.expression);
    return called && writeIn(called, isSignal);
  };

  /** `fn` is a call of a function of the file, `finish()`, or its name where it is given as a callback */
  const call = (fn: ts.Expression, written: ts.CallExpression, where: string, load?: Load): void => {
    if (reported.has(fn)) return;
    reported.add(fn);
    const most = where.length > 20 ? 12 : 20;
    const named = `${snippet(text(ts.isCallExpression(fn) ? fn.expression : fn), most)}()`;
    report(fn, `\`${named}\` writes \`${snippet(text(written.expression), most)}\` ${where} ${WHY}`, fixOf(load));
  };

  /**
   * What `given` writes as the callback of a promise that has settled, `promise` when it is given what that one gave:
   * a function written there, one of the file by its name, or a signal itself
   */
  const callback = (given: ts.Expression, where: string, promise?: ts.Expression): void => {
    if (ts.isArrowFunction(given) || ts.isFunctionExpression(given)) {
      const found: [ts.CallExpression, ts.CallExpression | undefined][] = [];
      ownNodes(given, (inner) => {
        if (isWrite(inner)) found.push([inner, undefined]);
        else {
          const written = writeOfCall(inner);
          if (written) found.push([inner as ts.CallExpression, written]);
        }
      });
      const value = new Set(
        given.parameters
          .map((p) => p.name)
          .filter(ts.isIdentifier)
          .map((p) => p.text),
      );
      const taking = promise && found.find(([made]) => made.arguments.some((passed) => names(passed, value)));
      const load = taking && loadOf(taking[0], promise, !taking[1]);
      for (const [made, written] of found) {
        if (written) call(made, written, where, load);
        else write(made, where, load);
      }
    } else if (ts.isIdentifier(given)) {
      const load: Load | undefined = promise && { from: quoted(promise) };
      if (isSignal(given)) {
        const which = snippet(text(given), room(where, 32, 49));
        const to = where.replace(/^in /, 'to ');
        report(
          given,
          `\`${which}\` is given ${to}, which writes it ${WHY}`,
          fixOf(load && { ...load, name: given.text }),
        );
      } else {
        const called = declaredFunction(given);
        const written = called && writeIn(called, isSignal);
        if (written) call(given, written, where, load);
      }
    } else if (isSignal(given)) {
      const to = where.replace(/^in /, 'to ');
      report(
        given,
        `\`${snippet(text(given), room(where, 32, 49))}\` is given ${to}, which writes it ${WHY}`,
        fixOf(undefined),
      );
    }
  };

  const visit = (node: ts.Node): void => {
    const method = settledCall(node);
    if (method && looksAt(node)) {
      const { expression, arguments: given } = node as ts.CallExpression;
      // What `.then()` hangs on is the load, when its first callback writes what it is given
      const promise = method === 'then' ? (expression as ts.PropertyAccessExpression).expression : undefined;
      given.forEach((argument, index) =>
        callback(bare(argument), `in \`.${method}()\``, index === 0 ? promise : undefined),
      );
    } else if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.arguments.length > 0 &&
      looksAt(node)
    ) {
      const helper = declaredFunction(node.expression);
      const later = helper && settledParameters(helper);
      if (later?.size) {
        const where = `in a callback of \`${snippet(node.expression.text, 12)}()\``;
        node.arguments.forEach((argument, index) => {
          if (later.has(index)) callback(bare(argument), where);
        });
      }
    }

    if (isAsync(node) && looksAt(node)) {
      const fn = node as ts.FunctionLikeDeclaration;
      const waiting: ts.Node[] = [];
      const writes: ts.CallExpression[] = [];
      const calls: [ts.CallExpression, ts.CallExpression][] = [];
      // The variables an `await` fills, each with what was awaited: `const found = await api.user()`
      const filled = new Map<string, ts.Expression>();
      ownNodes(fn, (inner) => {
        if (waits(inner)) waiting.push(inner);
        else if (isWrite(inner)) writes.push(inner);
        else {
          const written = writeOfCall(inner);
          if (written) calls.push([inner as ts.CallExpression, written]);
        }
        const target =
          ts.isVariableDeclaration(inner) && inner.initializer
            ? ([inner.name, inner.initializer] as const)
            : ts.isBinaryExpression(inner) && inner.operatorToken.kind === ts.SyntaxKind.EqualsToken
              ? ([inner.left, inner.right] as const)
              : undefined;
        const awaited = target && ts.isIdentifier(target[0]) && awaitIn(target[1]);
        if (awaited) filled.set((target[0] as ts.Identifier).text, awaited.expression);
      });
      /** What a write or a call is given of what the function waited for: the promise of it */
      const given = (made: ts.CallExpression): ts.Expression | undefined => {
        for (const argument of made.arguments) {
          const awaited = awaitIn(argument);
          if (awaited) return awaited.expression;
          const variable = names(argument, new Set(filled.keys()));
          if (variable) return filled.get(variable);
        }
        return undefined;
      };
      const after = <T extends ts.Node>(node: T): boolean => waiting.some((wait) => reaches(wait, node, fn));
      const taking = [...writes.map((made) => [made, true] as const), ...calls.map(([made]) => [made, false] as const)]
        .filter(([made]) => after(made) && given(made))
        .sort(([a], [b]) => a.pos - b.pos)[0];
      const load = taking && loadOf(taking[0], given(taking[0])!, taking[1]);
      for (const written of writes) {
        if (after(written)) write(written, 'after an `await`', load);
      }
      for (const [called, written] of calls) {
        if (after(called)) call(called, written, 'after an `await`', load);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return diagnostics;
};

export const asyncWriteOutsideAction: LintRuleDefinition = {
  meta: {
    code: ErrorCode.ASYNC_WRITE_OUTSIDE_ACTION,
    name: 'async-write-outside-action',
    severity: 'error',
    description: 'A signal written after an await, or in .then(), belongs in an async computed or an action.',
  },
  check,
};
