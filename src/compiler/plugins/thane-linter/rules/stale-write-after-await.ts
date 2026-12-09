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
 * Reported for a signal called with an argument that names a `const` the function read from that same signal,
 * with an `await` (or a `for await`) between the two. A value read from one signal and written to another is
 * what was meant to be sent, and is not reported; nor is what a function inside the function does.
 *
 * A signal is one the file declares with `signal(…)`, or one the build's type check knows for a signal.
 */

import ts from 'typescript';
import type { Diagnostic } from '../../../types.js';
import type { LintRuleDefinition } from './types.js';
import { ErrorCode, snippet } from '../../../errors.js';
import { UNTYPED, type CalleeKinds } from '../../../utils/callee-kinds.js';
import { createReporter } from './lint-utils.js';
import { bare, between, isAsync, ownNodes, signalWrites, waits } from './async-utils.js';

/** A `const` of a function, with the signals its value was read from */
interface Read {
  declaration: ts.VariableDeclaration;
  names: Set<string>;
  signals: Set<string>;
}

const namesOf = (binding: ts.BindingName, into = new Set<string>()): Set<string> => {
  if (ts.isIdentifier(binding)) into.add(binding.text);
  else for (const element of binding.elements) if (!ts.isOmittedExpression(element)) namesOf(element.name, into);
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
    ts.forEachChild(inner, visit);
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
      ts.forEachChild(node, visit);
    };
    visit(expression);
    return signals;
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
        if (!name || !waiting.some((wait) => between(read.declaration, wait, write, fn))) continue;
        report(
          write,
          `\`${snippet(text(write), 32)}\` writes \`${snippet(signal, 16)}\` from \`${snippet(name, 16)}\`, which was read before the \`await\`: a change made while it waited is lost.`,
          'Read the signal again after the `await`, in the write: `count(count() + 1)`.',
        );
        break;
      }
    }
  };

  const visit = (node: ts.Node): void => {
    if (isAsync(node)) checkFunction(node as ts.FunctionLikeDeclaration);
    ts.forEachChild(node, visit);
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
