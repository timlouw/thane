/**
 * THANE431 — computed-reads-later-declaration
 *
 * A computed works out its value as it is made, and so does a linked signal. A `const` or a `let` that is declared
 * after it in the code that makes it does not exist yet, and reading it throws JavaScript's `ReferenceError: Cannot
 * access 'b' before initialization`, which says nothing of the computed:
 *
 *   const a = computed(() => b() + 1);              // ❌ `b` is declared after `a`
 *   const b = computed(() => count() * 2);
 *
 *   const b = computed(() => count() * 2);          // ✅ declared before the computed that reads it
 *   const a = computed(() => b() + 1);
 *
 * Two computeds that read each other are such a pair whatever their order: the first one made reads the other.
 *
 * Reported for a name read in the function `computed()` or `linked()` is given, and in a callback of an array's
 * method that the function calls (`items().map((item) => b() + item)`), that resolves to a `const` or `let` of a
 * scope around the call, declared after it, where the call runs as that scope runs (not in a function written
 * there, which may run once the name exists). A read in a branch is reported too: declared first, the name exists
 * whichever branch the first run takes.
 *
 * An async computed starts when it is first read, and is left alone.
 */

import * as ts from 'typescript/ast';
import { ErrorCode, snippet } from '../../../errors.js';
import { isAsync, isNameOnly, wrapped, type WrittenFunction } from '../../../utils/ast-utils.js';
import { declarationOf, keywordOf } from '../../../utils/scope.js';
import { lintRule } from './lint-utils.js';
import { derivationIn, madeWith, runsNow } from './async-utils.js';

/** Whether `node` runs as `scope` runs: no function is written between them */
const runsWith = (node: ts.Node, scope: ts.Node): boolean => {
  for (let outer = node.parent; outer && outer !== scope; outer = outer.parent) {
    if (ts.isFunctionLike(outer) || ts.isClassLikeDeclaration(outer)) return false;
  }
  return true;
};

export const computedReadsLaterDeclaration = lintRule(
  ErrorCode.COMPUTED_READS_LATER_DECLARATION,
  'error',
  ({ sourceFile, report }) => {
    const visitDerivation = (fn: WrittenFunction): void => {
      const call = wrapped(fn).parent;
      const made = madeWith(fn, 20);
      const reported = new Set<string>();
      const visit = (node: ts.Node): void => {
        if (ts.isTypeNode(node)) return;
        // A function written here runs when it is called, but for a callback that runs now
        if (ts.isFunctionLike(node) && !runsNow(node)) return;
        if (ts.isIdentifier(node) && !isNameOnly(node) && !reported.has(node.text)) {
          const found = declarationOf(node);
          const keyword = found && keywordOf(found);
          if (
            (keyword === 'const' || keyword === 'let') &&
            found!.name.getStart(sourceFile) >= call.end &&
            runsWith(call, found!.scope)
          ) {
            reported.add(node.text);
            const later = snippet(node.text, 20);
            report(
              node,
              `${made[0]!.toUpperCase()}${made.slice(1)} reads \`${later}\` as it is made, and \`${later}\` is declared after it, so the read throws.`,
              `Declare \`${later}\` above it; if \`${later}\` reads it as well, work one of the two out from the signals both read.`,
            );
          }
          return;
        }
        node.forEachChild(visit);
      };
      visit(fn.body);
    };

    const visit = (node: ts.Node): void => {
      const fn = derivationIn(node);
      if (fn && !isAsync(fn)) visitDerivation(fn);
      node.forEachChild(visit);
    };

    visit(sourceFile);
  },
);
