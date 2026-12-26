/** Helpers shared by the rules about async computeds and actions (THANE420 to THANE424, THANE427 and THANE436). */

import * as ts from 'typescript/ast';
import { PUBLIC_RUNTIME_SPECIFIER } from '../../../../contracts/index.js';
import { snippet } from '../../../errors.js';
import type { CalleeKinds, DeclaredFunction } from '../../../utils/callee-kinds.js';
import {
  bare,
  isAsync,
  isHtmlTemplate,
  isWrittenFunction,
  propertyName,
  underOwnLoading,
  wrapped,
} from '../../../utils/ast-utils.js';
import { FN } from '../../../utils/constants.js';
import { declarationOf, declaredIn, importedFrom, type Declared } from '../../../utils/scope.js';
import { assignedBy, declaredFunction, eventOfSlot, slotsOf, type LintedFile } from './lint-utils.js';

/**
 * Whether `name`, called in the file, is thane's: the file imports it from `thane`, or does not say where it is
 * from. A function of that name which the file declares, or imports from another module, is the file's own.
 */
export const isThanes = (sourceFile: ts.SourceFile, name: string): boolean =>
  isFromThane(declaredIn(sourceFile).get(name));

/** The same for a name where it is read: a parameter or a variable around the read may have it too */
export const readsThanes = (read: ts.Identifier): boolean => isFromThane(declarationOf(read));

const isFromThane = (declared: Declared | undefined): boolean =>
  !declared || importedFrom(declared) === PUBLIC_RUNTIME_SPECIFIER;

/**
 * The function a call of `name` is given: of `computed(async () => …)` the arrow function, and of `effect(run)` the
 * function that the file declares as `run`
 */
export const functionGivenTo = (node: ts.Node, name: string): DeclaredFunction | undefined => {
  if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression) || node.expression.text !== name) {
    return undefined;
  }
  const given = node.arguments[0] && bare(node.arguments[0]);
  if (!given || isWrittenFunction(given)) return given;
  return ts.isIdentifier(given) ? declaredFunction(given) : undefined;
};

/** The function that works a value out, when `node` is a call that is given one: a `computed()` or a `linked()` */
export const derivationIn = (node: ts.Node): DeclaredFunction | undefined =>
  functionGivenTo(node, FN.COMPUTED) ?? functionGivenTo(node, FN.LINKED);

/** The function of an async computed, when `node` is one: `computed(async …)`, or by its type a promise's */
export const asyncDerivationIn = (
  node: ts.Node,
  { kindOf }: Pick<LintedFile, 'kindOf'>,
): DeclaredFunction | undefined => {
  const fn = functionGivenTo(node, FN.COMPUTED);
  return fn && (isAsync(fn) || kindOf(node as ts.CallExpression) === 'async-computed') ? fn : undefined;
};

/**
 * What a call of `computed()` or `linked()` makes, in a sentence: by the name it is declared under, where it has one,
 * as in "the computed `rows`", and otherwise "a computed"
 */
export const madeBy = (call: ts.Node, most: number, kind?: string): string => {
  kind ??= ((call as ts.CallExpression).expression as ts.Identifier).text === FN.LINKED ? 'linked signal' : 'computed';
  const { parent } = wrapped(call as ts.CallExpression);
  return (ts.isVariableDeclaration(parent) || ts.isPropertyAssignment(parent)) && ts.isIdentifier(parent.name)
    ? `the ${kind} \`${snippet(parent.name.text, most)}\``
    : `${kind.startsWith('a') ? 'an' : 'a'} ${kind}`;
};

/** The call that `fn` is written in as its first argument, when that is a call of `name`: `action(async () => …)` */
export const givenTo = (fn: ts.Node, name: string): ts.CallExpression | undefined => {
  if (!isWrittenFunction(fn)) return undefined;
  const call = wrapped(fn).parent;
  return ts.isCallExpression(call) && functionGivenTo(call, name) === fn ? call : undefined;
};

/** The call of `name` that is given `fn` by the name the file declares it under, and that alone uses it: `action(save)` */
const givenByName = (fn: ts.Node, name: string): ts.CallExpression | undefined => {
  const holder = ts.isFunctionDeclaration(fn) ? fn : isWrittenFunction(fn) ? wrapped(fn).parent : undefined;
  const isNamed = holder && (ts.isFunctionDeclaration(holder) || ts.isVariableDeclaration(holder));
  if (!isNamed || !holder.name || !ts.isIdentifier(holder.name)) return undefined;
  const calls = namedInFile(holder.name, holder.getSourceFile())
    .filter((use) => declarationOf(use)?.by === holder)
    .map((use) => wrapped(use).parent);
  return calls.length > 0 && calls.every((call) => functionGivenTo(call, name) === fn)
    ? (calls[0] as ts.CallExpression)
    : undefined;
};

/**
 * The call of `name` whose function `node` is written in, through the functions inside that one: for `action`,
 * the action a statement belongs to.
 */
export const callAround = (node: ts.Node, name: string): ts.CallExpression | undefined => {
  for (let inner: ts.Node | undefined = node; inner; inner = inner.parent) {
    const call = givenTo(inner, name) ?? givenByName(inner, name);
    if (call) return call;
  }
  return undefined;
};

/** The function `node` runs in: the nearest one around it */
export const functionAround = (node: ts.Node): ts.FunctionLikeDeclaration | undefined => {
  for (let outer = node.parent; outer; outer = outer.parent) {
    if (ts.isFunctionLike(outer)) return outer as ts.FunctionLikeDeclaration;
  }
  return undefined;
};

/** The nodes of a function's own body: what runs as the function does, and not what a function inside it holds */
export const ownNodes = (fn: ts.FunctionLikeDeclaration, visit: (node: ts.Node) => void): void => {
  const walk = (node: ts.Node): void => {
    if (ts.isFunctionLike(node)) return;
    visit(node);
    node.forEachChild(walk);
  };
  if (fn.body) {
    visit(fn.body);
    fn.body.forEachChild(walk);
  }
};

/** What runs the function it is given there and then: the methods of an array, `untrack()` and `batch()` */
const RUNS_NOW = new Set([
  'map',
  'filter',
  'find',
  'findIndex',
  'findLast',
  'findLastIndex',
  'some',
  'every',
  'reduce',
  'reduceRight',
  'forEach',
  'flatMap',
  'sort',
  'toSorted',
  'untrack',
  'batch',
]);

/** Whether a function is given to a call that runs it as it is called: `rows.forEach((row) => …)` */
export const runsNow = (fn: ts.Node): boolean => {
  const given = wrapped(fn as ts.Expression);
  const call = given.parent;
  if (!ts.isCallExpression(call) || !call.arguments.includes(given)) return false;
  const callee = call.expression;
  const name = ts.isPropertyAccessExpression(callee) ? callee.name.text : ts.isIdentifier(callee) ? callee.text : '';
  return RUNS_NOW.has(name);
};

/**
 * The first signal write that a function of the file (declaredFunction) makes as it is called: in its body, and
 * in a callback it hands to a method of an array, `untrack()` or `batch()`, which run it there and then. Not what
 * a function it makes or schedules (`setTimeout`) writes later, not a function it calls in turn, and nothing of
 * an `async` function, whose writes come when it is awaited.
 */
export const writeIn = (
  fn: DeclaredFunction,
  writes: (callee: ts.Expression) => boolean,
): ts.CallExpression | undefined =>
  isAsync(fn)
    ? undefined
    : findIn(
        fn,
        (node): node is ts.CallExpression =>
          ts.isCallExpression(node) && node.arguments.length > 0 && writes(node.expression),
      );

/**
 * What follows a call to the function it runs, by the call's callee: `functionOf`, one that the file declares, or
 * with the build's type check one of any other source of the project (`cart.clear`); and `writeOf`, the first signal
 * write such a function makes as it is called (writeIn).
 */
export const calledFunctions = ({ sourceFile, filePath, types, kindOf }: LintedFile) => {
  const inFile = (callee: ts.Expression): DeclaredFunction | undefined =>
    ts.isIdentifier(callee) ? declaredFunction(callee) : undefined;
  const elsewhere = (callee: ts.Expression): DeclaredFunction | undefined =>
    types.functionOf(filePath, callee.getStart(sourceFile), callee.end);
  return {
    functionOf: (callee: ts.Expression): DeclaredFunction | undefined => inFile(callee) ?? elsewhere(callee),
    writeOf(callee: ts.Expression): ts.CallExpression | undefined {
      const own = inFile(callee);
      if (own) return writeIn(own, (written) => kindOf(written) === 'signal');
      const other = elsewhere(callee);
      return other && writeIn(other, types.isSignalIn);
    },
  };
};

/** The first node of what a function does as it is called that `is` accepts: of its body, and of the callbacks it runs */
export const findIn = <T extends ts.Node>(fn: DeclaredFunction, is: (node: ts.Node) => node is T): T | undefined => {
  const visit = (node: ts.Node): T | undefined => {
    if (ts.isFunctionLike(node) && !runsNow(node)) return undefined;
    return is(node) ? node : node.forEachChild(visit);
  };
  return fn.body && visit(fn.body);
};

/**
 * Whether a function keeps what it makes or asks for, to give it again: it puts something in a `Map`, or in a variable
 * that is not its own. What it does is then done once, and not each time it is called.
 */
export const keepsWhatItMakes = (fn: DeclaredFunction): boolean =>
  !!findIn(fn, (node): node is ts.Expression => {
    if (ts.isCallExpression(node)) {
      return ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'set';
    }
    let target = assignedBy(node);
    while (target && (ts.isPropertyAccessExpression(target) || ts.isElementAccessExpression(target))) {
      target = bare(target.expression);
    }
    const declared = target && ts.isIdentifier(target) ? declarationOf(target) : undefined;
    return !!target && !(declared && within(declared.by, fn));
  });

/** Whether `node` waits: an `await`, or a `for await`, which waits on each turn */
export const waits = (node: ts.Node): boolean =>
  ts.isAwaitExpression(node) || (ts.isForOfStatement(node) && !!node.awaitModifier);

/** Whether `id` is the name of a member or of a key, and no variable: `x.id`, `{ id: 1 }` */
export const isMemberName = (id: ts.Identifier): boolean =>
  (ts.isPropertyAccessExpression(id.parent) || ts.isPropertyAssignment(id.parent)) && id.parent.name === id;

/** The first of the variables `named` that `node` reads anywhere in it: not a member, or a key, of that name */
export const names = (node: ts.Node, named: ReadonlySet<string>): string | undefined => {
  let found: string | undefined;
  const visit = (inner: ts.Node): void => {
    if (found) return;
    if (ts.isIdentifier(inner) && named.has(inner.text) && !isMemberName(inner)) found = inner.text;
    else inner.forEachChild(visit);
  };
  visit(node);
  return found;
};

/** The first `await` in `node`, not one of a function written in it */
export const awaitIn = (node: ts.Node): ts.AwaitExpression | undefined => {
  let found: ts.AwaitExpression | undefined;
  const visit = (inner: ts.Node): void => {
    if (found || ts.isFunctionLike(inner)) return;
    if (ts.isAwaitExpression(inner)) found = inner;
    else inner.forEachChild(visit);
  };
  visit(node);
  return found;
};

/** The loops of `within` that `node` is in */
const loopsAround = (node: ts.Node, within: ts.Node): ts.Node[] => {
  const loops: ts.Node[] = [];
  for (let outer = node.parent; outer && outer !== within; outer = outer.parent) {
    if (ts.isIterationStatement(outer, false)) loops.push(outer);
  }
  return loops;
};

/** Whether `inner` is `outer` or inside it */
const within = (inner: ts.Node, outer: ts.Node): boolean => inner.pos >= outer.pos && inner.end <= outer.end;

/**
 * Whether what `later` does can come after the wait `wait`, both of the function `fn`: the wait is written before
 * it (in its arguments too, `count(await next())`), or the two are in one loop. A wait in a block that ends with
 * `return` or `throw`, where `later` is not in that block, is not followed by it.
 */
export const reaches = (wait: ts.Node, later: ts.Node, fn: ts.Node): boolean => {
  for (let block = wait.parent; block && block !== fn; block = block.parent) {
    if (!ts.isBlock(block) || within(later, block)) continue;
    const last = block.statements.at(-1);
    if (last && (ts.isReturnStatement(last) || ts.isThrowStatement(last))) return false;
  }
  return wait.pos < later.end || loopsAround(later, fn).some((loop) => within(wait, loop));
};

/**
 * Whether the wait `wait` can come between `read` and `write`, all of the function `fn`: it is written between
 * them, or it is in a loop with the write that the read is before.
 */
export const between = (read: ts.Node, wait: ts.Node, write: ts.Node, fn: ts.Node): boolean =>
  reaches(wait, write, fn) &&
  ((read.end <= wait.pos && wait.pos < write.end) ||
    loopsAround(write, fn).some((loop) => within(wait, loop) && !within(read, loop)));

/** What a reference does with the async computed or the action it names */
export type Use =
  /** Its `error` is read, `user.error()`, anywhere but in the `failed` template of its own `when()` */
  | 'error'
  /** It is read again: `user.reload()` outside that `failed` template, or `user.optimistic()`, which an action reloads after */
  | 'reread'
  /** It is given to a `when()` with a `failed` template, in a branch of a condition on its `loading()`: shown for every failure */
  | 'failed'
  /** It is given to a `when()` with a `failed` template anywhere else, which keeps `ready` when a reload fails */
  | 'kept'
  /** Its `load()` is called, which rejects with what it threw */
  | 'load'
  /** It is given to something else, which may do any of these: a prop, an argument, a member of an object */
  | 'passed'
  /** It is written in an `html` template, or in a computed or a function that a template reads */
  | 'shown';

const inTemplate = (node: ts.Node): boolean => {
  for (let outer = node.parent; outer; outer = outer.parent) {
    if (isHtmlTemplate(outer)) return true;
  }
  return false;
};

/** The handler of an event of a template that `node` is written in, which reads when the event comes */
const handlerAround = (node: ts.Node): ts.Expression | undefined => {
  for (let outer = node.parent; outer; outer = outer.parent) {
    const slot =
      isHtmlTemplate(outer) &&
      slotsOf(outer).find((slot) => within(node, slot.expression) && eventOfSlot(slot) !== undefined);
    if (slot) return slot.expression;
  }
  return undefined;
};

/** The `failed` template of a `when()` that is given `id`'s computed itself, when `id` is written in it */
const inOwnFailed = (id: ts.Identifier): boolean => {
  for (let outer: ts.Node = id; outer.parent; outer = outer.parent) {
    const options = outer.parent.parent;
    const call = options?.parent;
    if (
      ts.isPropertyAssignment(outer.parent) &&
      outer.parent.initializer === outer &&
      ts.isIdentifier(outer.parent.name) &&
      outer.parent.name.text === 'failed' &&
      call &&
      ts.isCallExpression(call) &&
      ts.isIdentifier(call.expression) &&
      call.expression.text === FN.WHEN &&
      call.arguments[2] !== undefined &&
      bare(call.arguments[2]) === options
    ) {
      const shown = call.arguments[0] && bare(call.arguments[0]);
      if (shown && ts.isIdentifier(shown) && shown.text === id.text) return true;
    }
  }
  return false;
};

const useOf = (id: ts.Identifier): Use | undefined => {
  const named = wrapped(id);
  const parent = named.parent;
  if (ts.isPropertyAccessExpression(parent) && parent.expression === named) {
    const member = parent.name.text;
    // In its own `failed` template: shown when nothing it loaded can be, where a retry is no second read
    if (member === 'error') return inOwnFailed(id) ? undefined : 'error';
    if (member === 'reload') return inOwnFailed(id) ? undefined : 'reread';
    return member === 'optimistic' ? 'reread' : member === 'load' ? 'load' : undefined;
  }
  if (ts.isCallExpression(parent)) {
    // `user()`, `save(1)`
    if (parent.expression === named) return undefined;
    if (ts.isIdentifier(parent.expression) && parent.expression.text === FN.WHEN && parent.arguments[0] === named) {
      const options = parent.arguments[2] && bare(parent.arguments[2]);
      const failed =
        !!options &&
        ts.isObjectLiteralExpression(options) &&
        options.properties.some((property) => propertyName(property) === 'failed');
      return failed ? (underOwnLoading(parent) ? 'failed' : 'kept') : undefined;
    }
    return 'passed';
  }
  // `typeof user` in a type, and a statement of the name alone
  if (ts.isTypeQueryNode(parent) || ts.isExpressionStatement(parent)) return undefined;
  // `@click=${save}`: the event calls it, as `@click=${save()}` does
  const handler = handlerAround(id);
  if (handler && bare(handler) === id) return undefined;
  return 'passed';
};

/** Whether the declaration of `name` is exported: where it is declared, or by an `export { name }` of the file */
const isExported = (name: ts.Identifier, sourceFile: ts.SourceFile): boolean => {
  const statement = name.parent.parent.parent;
  if (
    ts.isVariableStatement(statement) &&
    statement.getModifiers()?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)
  ) {
    return true;
  }
  return sourceFile.statements.some(
    (other) =>
      (ts.isExportDeclaration(other) &&
        !!other.exportClause &&
        ts.isNamedExports(other.exportClause) &&
        other.exportClause.elements.some((element) => (element.propertyName ?? element.name).text === name.text)) ||
      (ts.isExportAssignment(other) && ts.isIdentifier(other.expression) && other.expression.text === name.text),
  );
};

/** The names of a file that read `name`, where no program says what each refers to: every other one of its text */
export const namedInFile = (name: ts.Identifier, sourceFile: ts.SourceFile): ts.Identifier[] => {
  const found: ts.Identifier[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isIdentifier(node) &&
      node !== name &&
      node.text === name.text &&
      // A member of something else, and the name of a property, are not this name
      !isMemberName(node) &&
      !ts.isImportSpecifier(node.parent) &&
      !ts.isExportSpecifier(node.parent)
    ) {
      found.push(node);
    }
    node.forEachChild(visit);
  };
  visit(sourceFile);
  return found;
};

/** The name of the function, or of the `computed()`, that `node` is worked out in: `const rows = () => …` */
const derivedAround = (node: ts.Node): ts.Identifier | undefined => {
  const fn = functionAround(node);
  // An `async` one has a failure of its own
  if (!fn || isAsync(fn)) return undefined;
  if (ts.isFunctionDeclaration(fn)) return fn.name;
  if (!isWrittenFunction(fn)) return undefined;
  const held = givenTo(fn, FN.COMPUTED) ?? givenTo(fn, FN.LINKED) ?? fn;
  const { parent } = wrapped(held);
  return ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name) ? parent.name : undefined;
};

/** The name of the `computed()` that is given a function by the name `reference`: `const shown = computed(rows)` */
const derivedBy = (reference: ts.Identifier): ts.Identifier | undefined => {
  const call = wrapped(reference).parent;
  if (!derivationIn(call) || (call as ts.CallExpression).expression === reference) return undefined;
  const { parent } = wrapped(call as ts.CallExpression);
  return ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name) ? parent.name : undefined;
};

/** Whether a reference is shown: written in a template, or in a computed or a function that one reads */
const isShown = (reference: ts.Identifier, types: CalleeKinds, seen: Set<ts.Identifier>): boolean => {
  if (inTemplate(reference)) return true;
  const derived = derivedAround(reference) ?? derivedBy(reference);
  if (!derived || seen.has(derived)) return false;
  seen.add(derived);
  const references = types.referencesTo(derived) ?? namedInFile(derived, derived.getSourceFile());
  return references.some((other) => !handlerAround(other) && isShown(other, types, seen));
};

/**
 * What the build's sources do with the async computed or the action that `name` declares, as far as a failure
 * of it goes. With the build's type check, every file's; without it, this file's, and nothing (undefined) for a
 * name the file exports, which another file may use in any way.
 */
export const usesOf = (name: ts.Identifier, { sourceFile, filePath, types }: LintedFile): Set<Use> | undefined => {
  let references = types.referencesOf(filePath, name.getStart(sourceFile), name.end);
  if (!references) {
    if (isExported(name, sourceFile)) return undefined;
    references = namedInFile(name, sourceFile);
  }
  const uses = new Set<Use>();
  for (const reference of references) {
    const use = useOf(reference);
    if (use) uses.add(use);
    if (!uses.has('shown') && isShown(reference, types, new Set())) uses.add('shown');
  }
  return uses;
};

/**
 * The declarations `const name = fn(…)` of a file, at any depth, where `fn` is a call that `made` accepts: each
 * name with its call.
 */
export const declaredBy = (
  sourceFile: ts.SourceFile,
  made: (call: ts.CallExpression, name: ts.Identifier) => boolean,
): { name: ts.Identifier; call: ts.CallExpression }[] => {
  const found: { name: ts.Identifier; call: ts.CallExpression }[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const call = bare(node.initializer);
      if (ts.isCallExpression(call) && made(call, node.name)) found.push({ name: node.name, call });
    }
    node.forEachChild(visit);
  };
  visit(sourceFile);
  return found;
};
