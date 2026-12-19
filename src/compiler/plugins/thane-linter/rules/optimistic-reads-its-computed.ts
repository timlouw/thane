/**
 * THANE430 — optimistic-reads-its-computed
 *
 * An optimistic value is applied over each value its async computed loads while the save is in flight. One that is
 * worked out from a read of the computed is the value shown when the action started, and it covers a newer value
 * that loads before the save ends:
 *
 *   likes.optimistic((likes() ?? 0) + 1);                       // ❌ the count of before, over the one that loads
 *   cart.optimistic((lines) => [...cart(), line]);              // ❌ the value shown, not the one it is applied over
 *
 *   likes.optimistic((shown) => (shown ?? 0) + 1);              // ✅ applied over each value that loads
 *
 * Reported for an `optimistic()` of an async computed whose first argument calls that same computed, as a value
 * or in the function it is given. What the argument reads of another signal (`count()`), and the computed's
 * `loading()` and `error()`, are not reports.
 *
 * An async computed is known by its type, from the build's type check, or by its declaration in the file,
 * `const likes = computed(async …)`.
 */

import ts from 'typescript';
import type { Diagnostic } from '../../../types.js';
import type { LintRuleDefinition } from './types.js';
import { ErrorCode, snippet } from '../../../errors.js';
import { UNTYPED, type CalleeKinds } from '../../../utils/callee-kinds.js';
import { OPTIMISTIC_MEMBER } from '../../../../contracts/index.js';
import { createReporter, declaredSignal } from './lint-utils.js';
import { bare } from './async-utils.js';

/** Source text with its runs of whitespace as one space, so that two writings of one name compare */
const flat = (text: string): string => text.replace(/\s+/g, ' ').trim();

const check = (sourceFile: ts.SourceFile, filePath: string, types: CalleeKinds = UNTYPED): Diagnostic[] => {
  const { diagnostics, report } = createReporter(
    sourceFile,
    filePath,
    ErrorCode.OPTIMISTIC_READS_ITS_COMPUTED,
    'error',
  );
  if (!sourceFile.text.includes(OPTIMISTIC_MEMBER)) return diagnostics;
  const text = (node: ts.Node): string => node.getText(sourceFile);

  /** Whether `node` is an async computed: by its type, or by its declaration in the file */
  const isAsyncComputed = (node: ts.Expression): boolean => {
    const kind = types.kindAt(filePath, node.getStart(sourceFile), node.end);
    if (kind !== 'unknown') return kind === 'async-computed';
    const name = bare(node);
    return ts.isIdentifier(name) && declaredSignal(name) === 'async-computed';
  };

  /** The calls without arguments of the async computed written `written` in `node`: each read of its value */
  const readsOf = (node: ts.Node, written: string): ts.CallExpression[] => {
    const found: ts.CallExpression[] = [];
    const visit = (inner: ts.Node): void => {
      if (
        ts.isCallExpression(inner) &&
        inner.arguments.length === 0 &&
        flat(text(bare(inner.expression))) === written &&
        isAsyncComputed(inner.expression)
      ) {
        found.push(inner);
      }
      ts.forEachChild(inner, visit);
    };
    visit(node);
    return found;
  };

  /** `text` of `node`, each of `reads` in it written as `name` */
  const replaced = (node: ts.Node, reads: ts.CallExpression[], name: string): string => {
    const start = node.getStart(sourceFile);
    let written = text(node);
    for (const read of [...reads].sort((a, b) => b.getStart(sourceFile) - a.getStart(sourceFile))) {
      written = written.slice(0, read.getStart(sourceFile) - start) + name + written.slice(read.end - start);
    }
    return written;
  };

  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === OPTIMISTIC_MEMBER &&
      node.arguments.length > 0 &&
      isAsyncComputed(node.expression.expression)
    ) {
      const computed = flat(text(bare(node.expression.expression)));
      const next = bare(node.arguments[0]!);
      const reads = readsOf(next, computed);
      if (reads.length > 0) {
        const name = snippet(computed, 24);
        if (ts.isArrowFunction(next) || ts.isFunctionExpression(next)) {
          const given = next.parameters[0];
          const parameter = given && ts.isIdentifier(given.name) ? given.name.text : 'shown';
          report(
            node,
            `The function given to \`${name}.optimistic()\` reads \`${name}()\`, the value on screen, and not the one it is applied over.`,
            `Read the value it is given in place of \`${name}()\`: \`(${snippet(parameter, 16)}) => …\`.`,
          );
        } else {
          const parameter = /\bshown\b/.test(text(next)) ? 'current' : 'shown';
          const body = replaced(next, reads, parameter);
          const written = `(${parameter}) => ${ts.isObjectLiteralExpression(next) ? `(${body})` : body}`;
          // The key, when one is given, stays as it is
          const rest = node.arguments.length > 1 ? ', …' : '';
          report(
            node,
            `\`${name}.optimistic()\` is worked out from \`${name}()\`, and covers any value that loads before the save ends.`,
            `Give it a function of the value it covers: \`${name}.optimistic(${snippet(written, 64)}${rest})\`.`,
          );
        }
      }
    }
    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
  return diagnostics;
};

export const optimisticReadsItsComputed: LintRuleDefinition = {
  meta: {
    code: ErrorCode.OPTIMISTIC_READS_ITS_COMPUTED,
    name: 'optimistic-reads-its-computed',
    severity: 'error',
    description: 'An optimistic value is a function of the value it covers, not a read of its computed.',
  },
  check,
};
