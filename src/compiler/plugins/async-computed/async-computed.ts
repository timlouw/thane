/**
 * Async computeds: `computed(async (signal) => …)` becomes a call of the runtime's async computed, with its
 * function written so that the run is followed across each `await`.
 *
 *   const user = computed(async (signal) => {
 *     const response = await fetch(`/api/users/${id()}`, { signal });
 *     return (await response.json()) as User;
 *   });
 *
 * becomes
 *
 *   const user = __ac((_r) => async (signal) => { try {
 *     const response = _r.a(await _r.p(fetch(`/api/users/${id()}`, { signal })));
 *     return (_r.a(await _r.p(response.json()))) as User;
 *   } finally { _r.p(); } });
 *
 * `_r` is the run (runtime/async-computed.ts): `p` ends the tracking before the function yields, and `a` starts it
 * again when the function resumes, so a signal read after an `await` is followed; `a` throws the run's abort when
 * the run was overtaken, so none of its code after the `await` runs. A `catch` of the function starts with
 * `_r.a()`: it does not handle that abort, and what it reads after an `await` that failed is followed too.
 *
 * What is rewritten is the function written in the call. An `await` of a function inside it is that function's.
 * A function without `async` that returns a promise (`computed(() => fetch(url()))`) and a function passed by
 * name (`computed(loadUser)`) are known by the type of the call, from the build's type check: each becomes an
 * async computed as it is, followed up to its first `await` (the linter warns of the second, THANE429).
 *
 * The synchronous `computed` is not touched, and a file without an async computed gets no edit.
 */
import * as ts from 'typescript/ast';
import { INTERNAL_RUNTIME_SPECIFIER, PUBLIC_RUNTIME_SPECIFIER, RUNTIME_HELPER } from '../../../contracts/index.js';
import { ErrorCode, TemplateError, snippet } from '../../errors.js';
import { UNTYPED, type CalleeKinds } from '../../utils/callee-kinds.js';
import type { SourceEdit } from '../../utils/source-editor.js';

const COMPUTED = 'computed';

/** A source that may hold a `computed(…)` call: asked before the file is parsed */
export const MAY_HOLD_COMPUTED = /\bcomputed\s*\(/;

/** What replaces a value that keeps arriving, the form the docs show */
const KEEPS_ARRIVING =
  'Keep the values in a `signal()`: an `effect()` opens the source and writes each one, and `onCleanup()` closes it.';

type FunctionWritten = ts.ArrowFunction | ts.FunctionExpression;

/** Through the parentheses around what a call is given */
const bare = (node: ts.Expression): ts.Expression => {
  while (ts.isParenthesizedExpression(node)) node = node.expression;
  return node;
};

const isAsync = (fn: FunctionWritten): boolean =>
  !!fn.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword);

/** Whether the file imports `name` from thane, under its own name */
export const importsFromThane = (sourceFile: ts.SourceFile, name: string): boolean =>
  sourceFile.statements.some((statement) => {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) return false;
    if (statement.moduleSpecifier.text !== PUBLIC_RUNTIME_SPECIFIER) return false;
    const clause = statement.importClause;
    const bindings = clause?.namedBindings;
    if (!clause || clause.phaseModifier === ts.SyntaxKind.TypeKeyword || !bindings || !ts.isNamedImports(bindings)) {
      return false;
    }
    return bindings.elements.some(
      (element) => !element.isTypeOnly && !element.propertyName && element.name.text === name,
    );
  });

/** A name for the run that the file does not write: `_r`, or `_r1`, `_r2`… */
const runName = (text: string): string => {
  for (let count = 0; ; count++) {
    const name = count === 0 ? '_r' : `_r${count}`;
    if (!new RegExp(`(?<![\\w$])${name}(?![\\w$])`).test(text)) return name;
  }
};

/** What an async computed is called in a sentence: by the name it is declared under, where it has one */
const named = (call: ts.CallExpression, first = false): string => {
  const declaration = call.parent;
  const name =
    (ts.isVariableDeclaration(declaration) || ts.isPropertyAssignment(declaration)) && ts.isIdentifier(declaration.name)
      ? `he async computed \`${snippet(declaration.name.text, 32)}\``
      : undefined;
  return name ? (first ? 'T' : 't') + name : first ? 'An async computed' : 'an async computed';
};

/**
 * The edits that make each async computed of a file a call of the runtime's, positioned on the file's parse;
 * none for a file without one. `types` is the build's type check, which knows a call for an async computed where
 * its function has no `async` to read. Throws THANE426 for a function that is a stream (`async function*`, a
 * `for await` in it) and for an `await using` in it, which waits where the build cannot write.
 *
 * The edits of one function start at shared positions (an `await` at the start of a body that is an expression),
 * and are listed in the order `applyEdits` needs: of two that start at one position, the later one lands in front.
 */
export const asyncComputedEdits = (
  sourceFile: ts.SourceFile,
  filePath: string,
  types: CalleeKinds = UNTYPED,
): SourceEdit[] => {
  if (!importsFromThane(sourceFile, COMPUTED)) return [];
  const edits: SourceEdit[] = [];
  const run = runName(sourceFile.text);
  const start = (node: ts.Node): number => node.getStart(sourceFile);
  const insert = (at: number, replacement: string): void => void edits.push({ start: at, end: at, replacement });
  /** Stops the build at `node`, with what is wrong there and what to write instead */
  const report = (node: ts.Node, message: string, fix: string): never => {
    throw new TemplateError(ErrorCode.ASYNC_COMPUTED_STREAM, message, fix)
      .at(start(node))
      .locatedIn(filePath, sourceFile);
  };

  /** The call's name becomes the runtime's, and what it is given a function of the run (`parameter`) that returns it */
  const call = (computed: ts.CallExpression, given: ts.Expression, parameter: string): void => {
    edits.push({
      start: start(computed.expression),
      end: computed.expression.end,
      replacement: RUNTIME_HELPER.ASYNC_COMPUTED,
    });
    insert(start(given), `${parameter} => `);
  };

  /** A function written in the call: every `await` and `catch` of its own, in the order they end */
  const inline = (computed: ts.CallExpression, given: ts.Expression, fn: FunctionWritten): void => {
    const awaits: ts.AwaitExpression[] = [];
    const catches: ts.CatchClause[] = [];
    const visit = (node: ts.Node): void => {
      // An `await` of a function or a class inside is not this run's
      if (ts.isFunctionLike(node) || ts.isClassLikeDeclaration(node)) return;
      if (ts.isForOfStatement(node) && node.awaitModifier) {
        report(
          node,
          `\`for await\` in ${named(computed)} gives a value on each turn, and an async computed has one value for a run.`,
          KEEPS_ARRIVING,
        );
      }
      if (ts.isVariableDeclarationList(node) && (node.flags & ts.NodeFlags.BlockScoped) === ts.NodeFlags.AwaitUsing) {
        report(
          node,
          `\`await using\` in ${named(computed)} waits where its block ends, which the build cannot follow.`,
          'Declare it with `const`, and release it in a `finally` with an `await` of its own.',
        );
      }
      node.forEachChild(visit);
      if (ts.isAwaitExpression(node)) awaits.push(node);
      if (ts.isCatchClause(node)) catches.push(node);
    };
    visit(fn.body);

    // Without an `await` the function is one stretch, which the runtime follows by itself
    if (awaits.length === 0) return call(computed, given, '()');
    call(computed, given, `(${run})`);

    const block = ts.isBlock(fn.body);
    // Before the closing brackets of an `await` that ends where the body does
    insert(fn.body.end, block ? ` finally { ${run}.p(); } }` : `; } finally { ${run}.p(); } }`);
    for (const awaited of awaits) {
      const at = start(awaited);
      edits.push({ start: at, end: at + 'await'.length, replacement: `${run}.a(await ${run}.p(` });
      insert(awaited.end, '))');
    }
    for (const clause of catches) insert(start(clause.block) + 1, ` ${run}.a();`);
    // After the `await` that starts where the body does, so in front of it
    insert(start(fn.body), block ? '{ try ' : '{ try { return ');
  };

  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === COMPUTED &&
      node.arguments[0]
    ) {
      const given = node.arguments[0];
      const fn = bare(given);
      if ((ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) && isAsync(fn)) {
        if (fn.asteriskToken) {
          report(
            fn,
            `${named(node, true)} is given a generator, which gives a value on each \`yield\`: it has one value for a run.`,
            KEEPS_ARRIVING,
          );
        }
        inline(node, given, fn);
      } else if (types.kindAt(filePath, start(node), node.end) === 'async-computed') {
        call(node, given, '()');
      }
    }
    node.forEachChild(visit);
  };
  visit(sourceFile);

  if (edits.length > 0) {
    // An import where the file ends is hoisted as any other is, and no edit of another transform starts there
    const end = sourceFile.text.length;
    insert(end, `\nimport { ${RUNTIME_HELPER.ASYNC_COMPUTED} } from '${INTERNAL_RUNTIME_SPECIFIER}';\n`);
  }
  return edits;
};
