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
 * or in the function it is given, and through what the file declares: a `const` that was worked out from it, and a
 * computed or a function that reads it (`shown()`). What the argument reads of another signal (`count()`), and the computed's
 * `loading()` and `error()`, are not reports.
 *
 * An async computed is known by its type, from the build's type check, or by its declaration in the file,
 * `const likes = computed(async …)`.
 */

import * as ts from 'typescript/ast';
import { ErrorCode, snippet } from '../../../errors.js';
import { bare, isNameOnly, isWrittenFunction } from '../../../utils/ast-utils.js';
import { OPTIMISTIC_MEMBER } from '../../../../contracts/index.js';
import { constValue } from '../../../utils/scope.js';
import { declaredSignal, derivationOf, lintRule } from './lint-utils.js';

/** Source text with its runs of whitespace as one space, so that two writings of one name compare */
const flat = (text: string): string => text.replace(/\s+/g, ' ').trim();

export const optimisticReadsItsComputed = lintRule(
  ErrorCode.OPTIMISTIC_READS_ITS_COMPUTED,
  'error',
  ({ sourceFile, text, kindOf, report }) => {
    if (!sourceFile.text.includes(OPTIMISTIC_MEMBER)) return;
    /** The calls without arguments of the async computed written `written` in `node`: each read of its value */
    const readsOf = (node: ts.Node, written: string): ts.CallExpression[] => {
      const found: ts.CallExpression[] = [];
      const visit = (inner: ts.Node): void => {
        if (
          ts.isCallExpression(inner) &&
          inner.arguments.length === 0 &&
          flat(text(bare(inner.expression))) === written &&
          kindOf(inner.expression) === 'async-computed'
        ) {
          found.push(inner);
        }
        inner.forEachChild(visit);
      };
      visit(node);
      return found;
    };

    /**
     * The name in `node` through which it reads the async computed written `written`: a `const` whose value reads it,
     * or a computed or a function of the file, called, that does. Without `consts`, only what is called: a function of
     * the value covered may use what was worked out before it, a choice made once (`const starred = !ticket.starred`).
     */
    const readsThrough = (
      node: ts.Node,
      written: string,
      consts = true,
      seen = new Set<ts.Node>(),
    ): ts.Identifier | undefined => {
      const reads = (inner: ts.Node | undefined): boolean => {
        if (!inner || seen.has(inner)) return false;
        seen.add(inner);
        return readsOf(inner, written).length > 0 || !!readsThrough(inner, written, true, seen);
      };
      const visit = (inner: ts.Node): ts.Identifier | undefined => {
        const called = ts.isCallExpression(inner.parent) && inner.parent.expression === inner;
        if (ts.isIdentifier(inner) && !isNameOnly(inner) && (called || consts)) {
          const value = called ? derivationOf(inner)?.body : constValue(inner);
          // A `const` that holds a function or a call of the runtime's (`signal(…)`) is no value worked out here
          if (value && (called || !(ts.isFunctionLike(value) || declaredSignal(inner))) && reads(value)) return inner;
        }
        return inner.forEachChild(visit);
      };
      return visit(node);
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
        kindOf(node.expression.expression) === 'async-computed'
      ) {
        const computed = flat(text(bare(node.expression.expression)));
        const next = bare(node.arguments[0]!);
        const reads = readsOf(next, computed);
        const covering = ts.isFunctionLike(next) && next.parameters.length > 0;
        const through = reads.length === 0 ? readsThrough(next, computed, !covering) : undefined;
        if (through) {
          const name = snippet(computed, 16);
          const called = ts.isCallExpression(through.parent) && through.parent.expression === through;
          report(
            node,
            `\`${name}.optimistic()\` is worked out from \`${name}()\` through \`${snippet(through.text, 16)}${called ? '()' : ''}\`, and covers any value that loads before the save ends.`,
            `Give it a function that makes the change to the value it covers: \`${name}.optimistic((shown) => …)\`.`,
          );
        } else if (reads.length > 0) {
          const name = snippet(computed, 24);
          if (isWrittenFunction(next)) {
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
      node.forEachChild(visit);
    };

    visit(sourceFile);
  },
);
