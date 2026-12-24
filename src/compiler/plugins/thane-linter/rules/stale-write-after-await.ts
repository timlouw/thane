/**
 * THANE422 — stale-write-after-await
 *
 * A value read from a signal before an `await` is the value of then. While the function waits, the signal may be
 * written by anything else, and a write after the `await` that is worked out from the old value puts that change
 * back as if it had not happened.
 *
 *   const add = action(async () => {
 *     const n = count();
 *     await api.save(n + 1);
 *     count(n + 1);                 // ❌ a click while it saved is lost
 *   });
 *
 *   const add = action(async () => {
 *     await api.save(count() + 1);
 *     count(count() + 1);           // ✅ read where it is written
 *   });
 *
 * A choice that is made once, sent, and then shown is the value that was saved, and is not reported:
 *
 *     const next = !starred();
 *     await api.star(next);
 *     starred(next);                // ✅
 *
 * Reported for a signal called with an argument that names a `const` the function read from that same signal,
 * with an `await` (or a `for await`) between the two. A value read from one signal and written to another is
 * what was meant to be sent, and is not reported; nor is what a function inside the function does.
 *
 * A signal is one the file declares with `signal(…)`, or one the build's type check knows for a signal.
 */

import * as ts from 'typescript/ast';
import type { Diagnostic } from '../../../types.js';
import type { LintRuleDefinition } from './types.js';
import { ErrorCode, snippet } from '../../../errors.js';
import { UNTYPED, type CalleeKinds } from '../../../utils/callee-kinds.js';
import { createReporter } from './lint-utils.js';
import { bare, between, isAsync, ownNodes, signalWrites, waits } from './async-utils.js';
import { shorthandName } from '../../../utils/ast-utils.js';

/** A `const` of a function, with the signals its value was read from */
interface Read {
  declaration: ts.VariableDeclaration;
  names: Set<string>;
  signals: Set<string>;
}

const namesOf = (binding: ts.BindingName, into = new Set<string>()): Set<string> => {
  if (ts.isIdentifier(binding)) into.add(binding.text);
  else for (const element of binding.elements) if (element.name) namesOf(element.name, into);
  return into;
};

/** The first of `names` that `node` reads: as a value, not as the name of a member */
const namedIn = (node: ts.Node, names: Set<string>): string | undefined => {
  let found: string | undefined;
  const visit = (inner: ts.Node): void => {
    if (found) return;
    if (
      ts.isIdentifier(inner) &&
      names.has(inner.text) &&
      !(ts.isPropertyAccessExpression(inner.parent) && inner.parent.name === inner) &&
      !(ts.isPropertyAssignment(inner.parent) && inner.parent.name === inner)
    ) {
      found = inner.text;
    }
    inner.forEachChild(visit);
  };
  visit(node);
  return found;
};

const check = (sourceFile: ts.SourceFile, filePath: string, types: CalleeKinds = UNTYPED): Diagnostic[] => {
  const { diagnostics, report } = createReporter(sourceFile, filePath, ErrorCode.STALE_WRITE_AFTER_AWAIT, 'error');
  const isSignal = signalWrites(sourceFile, filePath, types);
  const text = (node: ts.Node): string => node.getText(sourceFile);

  /** The signals an expression reads where it stands: each `count()`, as the file writes the signal */
  const signalsRead = (expression: ts.Expression): Set<string> => {
    const signals = new Set<string>();
    const visit = (node: ts.Node): void => {
      if (ts.isFunctionLike(node)) return;
      if (ts.isCallExpression(node) && node.arguments.length === 0 && isSignal(node.expression)) {
        signals.add(text(bare(node.expression)));
      }
      node.forEachChild(visit);
    };
    visit(expression);
    return signals;
  };

  /** Whether an `await` is part of `node` itself, outside a function inside it */
  const ownWait = (node: ts.Node): boolean =>
    !ts.isFunctionLike(node) && (waits(node) || !!node.forEachChild((child) => ownWait(child) || undefined));

  /**
   * The write as it reads the signal again: each read of `name` in it replaced by what the `const` was read from
   * (`text(before + x)` gives `text(text() + x)`). Undefined for a name that a destructuring gave, which has no
   * expression of its own, and for a write that waits itself, where a read in its place would be read before the
   * wait too.
   */
  const readAgain = (write: ts.CallExpression, declaration: ts.VariableDeclaration, name: string) => {
    const value = declaration.initializer;
    if (!ts.isIdentifier(declaration.name) || !value || ownWait(write)) return undefined;
    const plain =
      ts.isCallExpression(value) ||
      ts.isIdentifier(value) ||
      ts.isPropertyAccessExpression(value) ||
      ts.isElementAccessExpression(value) ||
      ts.isParenthesizedExpression(value);
    const read = plain ? text(value) : `(${text(value)})`;
    const edits: { start: number; end: number; with: string }[] = [];
    const visit = (node: ts.Node): void => {
      if (ts.isShorthandPropertyAssignment(node) && shorthandName(node).text === name) {
        edits.push({ start: node.name.getStart(sourceFile), end: node.name.end, with: `${name}: ${read}` });
        return;
      }
      if (
        ts.isIdentifier(node) &&
        node.text === name &&
        !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node) &&
        !(ts.isPropertyAssignment(node.parent) && node.parent.name === node)
      ) {
        edits.push({ start: node.getStart(sourceFile), end: node.end, with: read });
      }
      node.forEachChild(visit);
    };
    write.arguments.forEach(visit);
    const start = write.getStart(sourceFile);
    let result = text(write);
    for (const edit of edits.reverse()) {
      result = result.slice(0, edit.start - start) + edit.with + result.slice(edit.end - start);
    }
    return result;
  };

  /** Whether the write gives its signal a `const` as it is, which what was waited for was given, alone or in a request */
  const isWhatWasSent = (write: ts.CallExpression, name: string, waited: readonly ts.Node[]): boolean => {
    const value = bare(write.arguments[0]!);
    return (
      ts.isIdentifier(value) &&
      value.text === name &&
      waited.some((wait) => ts.isAwaitExpression(wait) && namedIn(wait.expression, new Set([name])) !== undefined)
    );
  };

  const checkFunction = (fn: ts.FunctionLikeDeclaration): void => {
    const reads: Read[] = [];
    const waiting: ts.Node[] = [];
    const writes: ts.CallExpression[] = [];
    ownNodes(fn, (node) => {
      if (waits(node)) waiting.push(node);
      if (
        ts.isVariableDeclaration(node) &&
        node.initializer &&
        ts.isVariableDeclarationList(node.parent) &&
        node.parent.flags & ts.NodeFlags.Const
      ) {
        const signals = signalsRead(node.initializer);
        if (signals.size > 0) reads.push({ declaration: node, names: namesOf(node.name), signals });
      } else if (ts.isCallExpression(node) && node.arguments.length > 0 && isSignal(node.expression)) {
        writes.push(node);
      }
    });
    if (waiting.length === 0) return;

    for (const write of writes) {
      const signal = text(bare(write.expression));
      for (const read of reads) {
        if (!read.signals.has(signal)) continue;
        const name = write.arguments.map((argument) => namedIn(argument, read.names)).find(Boolean);
        if (!name) continue;
        const waited = waiting.filter((wait) => between(read.declaration, wait, write, fn));
        if (waited.length === 0 || isWhatWasSent(write, name, waited)) continue;
        // `const before = items(); … items(before)`: an undo, which read again would write what is there
        const copy = read.declaration.initializer && text(bare(read.declaration.initializer)) === `${signal}()`;
        const undoes = copy && ts.isIdentifier(read.declaration.name) && ts.isIdentifier(bare(write.arguments[0]!));
        const again = undoes ? undefined : readAgain(write, read.declaration, name);
        report(
          write,
          `\`${snippet(text(write), 32)}\` writes \`${snippet(signal, 16)}\` from \`${snippet(name, 16)}\`, which was read before the \`await\`: a change made while it waited is lost.`,
          undoes
            ? `Undo your own change alone, on what \`${snippet(signal, 16)}()\` holds by then, or show the change with \`optimistic()\`, which undoes itself.`
            : again
              ? `Read the signal again after the \`await\`, in the write: \`${snippet(again, 64)}\`.`
              : `Read \`${snippet(signal, 16)}()\` again after the \`await\`, in the place of \`${snippet(name, 16)}\`.`,
        );
        break;
      }
    }
  };

  const visit = (node: ts.Node): void => {
    if (isAsync(node)) checkFunction(node as ts.FunctionLikeDeclaration);
    node.forEachChild(visit);
  };
  visit(sourceFile);
  return diagnostics;
};

export const staleWriteAfterAwait: LintRuleDefinition = {
  meta: {
    code: ErrorCode.STALE_WRITE_AFTER_AWAIT,
    name: 'stale-write-after-await',
    severity: 'error',
    description: 'A write after an await is not worked out from a value the signal had before it.',
  },
  check,
};
